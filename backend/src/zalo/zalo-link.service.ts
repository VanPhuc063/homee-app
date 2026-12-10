import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma, ReportChannel } from '@prisma/client';
import { Cron } from '@nestjs/schedule';
import { createHmac, randomInt } from 'crypto';
import { projectWritable } from '../billing/read-only.middleware';
import { decryptToken } from '../google-drive/crypto.util';
import { DriveStorageService } from '../google-drive/drive-storage.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectsService } from '../projects/projects.service';
import { ZaloService } from './zalo.service';

const DRIVE_STATUSES = new Set(['ok', 'auth_lost', 'quota_full', 'file_deleted']);
const DRIVE_STATUS_TEXT: Record<string, string> = {
  auth_lost: 'Bot Zalo mất quyền ghi Google Drive của chủ nhà',
  quota_full: 'Google Drive của chủ nhà đã đầy, ảnh Zalo chưa lưu được',
  file_deleted: 'Thư mục ảnh Zalo trên Drive bị xoá, bot đang tạo lại',
};

interface PendingLink {
  zaloProjectId: string;
  groupId: string;
  groupName: string;
  linkedBy: string;
  at: string;
}

const str = (v: unknown, max = 300): string => (typeof v === 'string' ? v.slice(0, max) : '');

/**
 * Z2 — thầu chọn báo cáo qua nhóm Zalo: app cấp mã công trình (NKTC-1234), thầu gửi mã vào nhóm,
 * bot báo `group.linked`, thầu/chủ nhà bấm xác nhận thì nhóm mới thuộc dự án (ai trong nhóm cũng gõ
 * được mã nên không tự nhận). Sau khi gắn, app gửi quyền Drive của chủ nhà sang bot để chủ nhà chỉ
 * cấp quyền 1 lần.
 */
@Injectable()
export class ZaloLinkService {
  private logger = new Logger(ZaloLinkService.name);

  constructor(
    private prisma: PrismaService,
    private projects: ProjectsService,
    private zalo: ZaloService,
    private notifications: NotificationsService,
    private driveStorage: DriveStorageService,
  ) {}

  async getChannel(projectId: string, userId: string) {
    await this.projects.requireMember(projectId, userId);
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        reportChannel: true,
        reportCode: true,
        zaloProjectId: true,
        zaloGroupName: true,
        zaloLinkedAt: true,
        zaloPendingLink: true,
        driveAccountId: true,
        driveBotStatus: true,
        driveBotDetail: true,
        driveBotStatusAt: true,
        driveTokenSyncedAt: true,
        driveTokenError: true,
        zaloSenders: { orderBy: { lastSeen: 'desc' }, select: { uid: true, name: true, userId: true } },
      },
    });
    if (!p) throw new NotFoundException();
    const pending = p.zaloPendingLink as PendingLink | null;
    return {
      channel: p.reportChannel,
      code: p.reportCode,
      linked: p.zaloProjectId
        ? { groupName: p.zaloGroupName ?? p.zaloProjectId, linkedAt: p.zaloLinkedAt }
        : null,
      pending: pending ? { groupName: pending.groupName, linkedBy: pending.linkedBy, at: pending.at } : null,
      drive: {
        hasAccount: !!p.driveAccountId,
        botStatus: p.driveBotStatus,
        botDetail: p.driveBotDetail,
        botStatusAt: p.driveBotStatusAt,
        syncedAt: p.driveTokenSyncedAt,
        syncError: p.driveTokenError,
      },
      botConfigured: !!process.env.ZALO_BOT_URL,
      senders: p.zaloSenders,
    };
  }

  /** Chọn cách báo cáo; chọn Zalo lần đầu thì cấp mã công trình. */
  async setChannel(projectId: string, userId: string, channel: ReportChannel) {
    await this.projects.requireMember(projectId, userId, ['MAIN_CONTRACTOR', 'OWNER']);
    if (channel !== 'APP' && channel !== 'ZALO') throw new BadRequestException('channel phải là APP hoặc ZALO');
    await this.prisma.project.update({ where: { id: projectId }, data: { reportChannel: channel } });
    if (channel === 'ZALO') await this.ensureCode(projectId);
    return this.getChannel(projectId, userId);
  }

  private async ensureCode(projectId: string): Promise<string> {
    const p = await this.prisma.project.findUnique({ where: { id: projectId }, select: { reportCode: true } });
    if (p?.reportCode) return p.reportCode;
    for (let i = 0; i < 20; i++) {
      const code = `NKTC-${randomInt(1000, 10000)}`;
      try {
        await this.prisma.project.update({ where: { id: projectId }, data: { reportCode: code } });
        return code;
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') continue;
        throw e;
      }
    }
    // Hết mã 4 số còn trống thì dùng 6 số.
    const code = `NKTC-${randomInt(100000, 1000000)}`;
    await this.prisma.project.update({ where: { id: projectId }, data: { reportCode: code } });
    return code;
  }

  /** Thầu/chủ nhà xác nhận (hoặc từ chối) nhóm Zalo vừa gửi mã. */
  async confirmPending(projectId: string, userId: string, accept: boolean) {
    await this.projects.requireMember(projectId, userId, ['MAIN_CONTRACTOR', 'OWNER']);
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { zaloPendingLink: true },
    });
    const pending = p?.zaloPendingLink as PendingLink | null;
    if (!pending) throw new BadRequestException('Không có nhóm Zalo nào đang chờ xác nhận');
    if (accept) {
      const taken = await this.prisma.project.findUnique({
        where: { zaloProjectId: pending.zaloProjectId },
        select: { id: true, name: true },
      });
      if (taken && taken.id !== projectId) {
        throw new ConflictException(`Nhóm này đang gắn với dự án "${taken.name}"`);
      }
      await this.zalo.link(projectId, pending.zaloProjectId);
      await this.prisma.project.update({
        where: { id: projectId },
        data: {
          zaloGroupName: pending.groupName,
          zaloLinkedAt: new Date(),
          zaloPendingLink: Prisma.DbNull,
          reportChannel: 'ZALO',
        },
      });
      await this.syncDriveToken(projectId).catch(() => undefined);
    } else {
      await this.prisma.project.update({ where: { id: projectId }, data: { zaloPendingLink: Prisma.DbNull } });
    }
    return this.getChannel(projectId, userId);
  }

  async unlinkGroup(projectId: string, userId: string) {
    await this.projects.requireMember(projectId, userId, ['MAIN_CONTRACTOR', 'OWNER']);
    const p = await this.prisma.project.findUnique({ where: { id: projectId }, select: { zaloProjectId: true } });
    if (p?.zaloProjectId) await this.botDeleteToken(p.zaloProjectId).catch(() => undefined);
    await this.zalo.unlink(projectId);
    await this.prisma.project.update({
      where: { id: projectId },
      data: { zaloGroupName: null, zaloLinkedAt: null, driveTokenSyncedAt: null, driveTokenError: null },
    });
    return this.getChannel(projectId, userId);
  }

  /** Gắn người gửi Zalo với thành viên dự án (null = bỏ gắn). */
  async mapSender(projectId: string, actorId: string, uid: string, userId: string | null) {
    await this.projects.requireMember(projectId, actorId, ['MAIN_CONTRACTOR', 'OWNER']);
    if (userId) {
      const m = await this.prisma.projectMember.findUnique({ where: { projectId_userId: { projectId, userId } } });
      if (!m) throw new BadRequestException('Người này không thuộc dự án');
    }
    const r = await this.prisma.zaloSender.updateMany({ where: { projectId, uid }, data: { userId } });
    if (!r.count) throw new NotFoundException('Không thấy người gửi này trong nhóm');
    return { ok: true };
  }

  // ── sự kiện từ bot ─────────────────────────────────────────────────────────

  /** `group.linked`: tìm dự án theo mã, giữ lại chờ xác nhận. Mã không khớp dự án nào thì bỏ qua. */
  async onGroupLinked(data: Record<string, any>) {
    const code = str(data?.code, 30).toUpperCase().replace(/^NKTC-?/, 'NKTC-');
    const zaloProjectId = str(data?.project?.id, 64);
    if (!code || !zaloProjectId) return { ok: true, ignored: true };
    const project = await this.prisma.project.findUnique({
      where: { reportCode: code },
      select: { id: true, name: true, zaloProjectId: true },
    });
    if (!project) return { ok: true, ignored: true };
    const groupName = str(data?.group?.name) || str(data?.project?.name) || zaloProjectId;
    if (project.zaloProjectId === zaloProjectId) {
      await this.prisma.project.update({ where: { id: project.id }, data: { zaloGroupName: groupName } });
      return { ok: true };
    }
    const pending: PendingLink = {
      zaloProjectId,
      groupId: str(data?.group?.id, 64),
      groupName,
      linkedBy: str(data?.linked_by?.name, 200),
      at: new Date(typeof data?.ts === 'number' ? data.ts : Date.now()).toISOString(),
    };
    await this.prisma.project.update({
      where: { id: project.id },
      data: { zaloPendingLink: pending as unknown as Prisma.InputJsonValue },
    });
    await this.notifications.notifyProject(project.id, {
      title: 'Nhóm Zalo xin gắn công trình',
      body: `Nhóm "${groupName}" vừa gửi mã ${code}${pending.linkedBy ? ` (${pending.linkedBy})` : ''}. Mở Cách báo cáo để xác nhận.`,
      type: 'ZALO_LINK_PENDING',
      data: { projectId: project.id },
      roles: ['MAIN_CONTRACTOR', 'OWNER'],
    });
    return { ok: true };
  }

  /** `drive.status`: lưu trạng thái, báo chủ nhà khi có sự cố (bot chỉ gửi khi trạng thái đổi). */
  async onDriveStatus(data: Record<string, any>) {
    const zaloProjectId = str(data?.project?.id, 64);
    const status = str(data?.status, 30);
    if (!zaloProjectId || !DRIVE_STATUSES.has(status)) return { ok: true, ignored: true };
    const project = await this.prisma.project.findUnique({
      where: { zaloProjectId },
      select: { id: true, name: true, driveBotStatusAt: true },
    });
    if (!project) return { ok: true, ignored: true };
    const at = new Date(typeof data?.ts === 'number' ? data.ts : Date.now());
    if (project.driveBotStatusAt && project.driveBotStatusAt > at) return { ok: true, stale: true };
    const detail = str(data?.detail, 500) || null;
    await this.prisma.project.update({
      where: { id: project.id },
      data: { driveBotStatus: status, driveBotDetail: detail, driveBotStatusAt: at },
    });
    if (status !== 'ok' && status !== 'file_deleted') {
      await this.notifications.notifyProject(project.id, {
        title: 'Cảnh báo Google Drive',
        body: `${DRIVE_STATUS_TEXT[status]} — "${project.name}".${detail ? ` ${detail}` : ''}`,
        type: 'DRIVE_BOT_STATUS',
        data: { projectId: project.id },
        roles: ['OWNER', 'MAIN_CONTRACTOR'],
      });
    }
    return { ok: true };
  }

  // ── gửi quyền Drive sang bot ───────────────────────────────────────────────

  /** Gửi refresh token Drive của chủ nhà sang bot cho công trình đã gắn nhóm. */
  async syncDriveToken(projectId: string): Promise<{ ok: boolean; error?: string }> {
    const p = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        zaloProjectId: true,
        driveAccountId: true,
        driveAccount: { select: { email: true, refreshTokenEncrypted: true } },
      },
    });
    if (!p?.zaloProjectId) return { ok: false, error: 'Công trình chưa gắn nhóm Zalo' };
    const fail = async (error: string) => {
      await this.prisma.project.update({ where: { id: projectId }, data: { driveTokenError: error } });
      return { ok: false, error };
    };
    if (!p.driveAccountId || !p.driveAccount) return fail('Chủ nhà chưa kết nối Google Drive cho công trình');
    try {
      const rootFolderId = await this.driveStorage.rootFolderId(p.driveAccountId);
      const res = await this.botRequest('PUT', p.zaloProjectId, {
        refresh_token: decryptToken(p.driveAccount.refreshTokenEncrypted),
        email: p.driveAccount.email,
        root_folder_id: rootFolderId,
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { reason?: string };
        const msg =
          res.status === 422 && body.reason === 'client_mismatch'
            ? 'Bot và app dùng khác ứng dụng Google (GOOGLE_CLIENT_ID)'
            : res.status === 422
              ? 'Quyền Drive đã hết hạn, chủ nhà cần kết nối lại Drive'
              : res.status === 404
                ? 'Bot không còn công trình này'
                : `Bot trả lỗi ${res.status}`;
        this.logger.warn(`Gửi quyền Drive sang bot thất bại (${res.status}) cho dự án ${projectId}`);
        return fail(msg);
      }
      await this.prisma.project.update({
        where: { id: projectId },
        data: { driveTokenSyncedAt: new Date(), driveTokenError: null },
      });
      return { ok: true };
    } catch (e) {
      return fail(e instanceof Error ? e.message.slice(0, 300) : 'Không gửi được quyền Drive sang bot');
    }
  }

  async resyncDriveToken(projectId: string, userId: string) {
    await this.projects.requireMember(projectId, userId, ['MAIN_CONTRACTOR', 'OWNER']);
    return this.syncDriveToken(projectId);
  }

  private async botDeleteToken(zaloProjectId: string) {
    await this.botRequest('DELETE', zaloProjectId, null);
  }

  /** Trạng thái "dừng lưu tệp" đã báo bot thành công (mã công trình bot → paused). Khởi động lại thì báo lại hết. */
  private pausePushed = new Map<string, boolean>();

  /**
   * Mỗi 5 phút: gói dự án hết hạn ⇒ báo bot dừng tải ảnh/tệp lên Drive; gia hạn ⇒ báo mở lại.
   * Chỉ gọi bot khi trạng thái đổi so với lần báo được gần nhất (bot lưu cờ trên đĩa).
   */
  @Cron('*/5 * * * *')
  async syncUploadPause() {
    if (!process.env.ZALO_BOT_URL) return;
    const linked = await this.prisma.project.findMany({
      where: { zaloProjectId: { not: null } },
      select: { id: true, zaloProjectId: true },
    });
    for (const p of linked) {
      const paused = !(await projectWritable(this.prisma, p.id));
      if (this.pausePushed.get(p.zaloProjectId!) === paused) continue;
      try {
        const res = await this.botRequest('PUT', p.zaloProjectId!, { paused, reason: paused ? 'Gói dự án trên app đã hết hạn' : '' }, 'upload-pause');
        if (res.ok) {
          this.pausePushed.set(p.zaloProjectId!, paused);
          if (paused) this.logger.log(`Báo bot dừng lưu tệp Zalo: dự án ${p.id} hết gói`);
        } else {
          // 404: bot chưa có công trình này hoặc bot bản cũ — không ghi nhớ, 5 phút sau thử lại.
          this.logger.warn(`Báo bot upload-pause ${p.id} lỗi HTTP ${res.status}`);
        }
      } catch (e) {
        this.logger.warn(`Báo bot upload-pause ${p.id} lỗi: ${(e as Error).message}`);
      }
    }
  }

  private async botRequest(
    method: 'PUT' | 'DELETE',
    zaloProjectId: string,
    payload: object | null,
    endpoint: 'drive-token' | 'upload-pause' = 'drive-token',
  ) {
    const base = process.env.ZALO_BOT_URL?.replace(/\/+$/, '');
    const secret = process.env.ZALO_WEBHOOK_SECRET ?? '';
    if (!base || secret.length < 16) throw new Error('Chưa cấu hình ZALO_BOT_URL / ZALO_WEBHOOK_SECRET');
    const body = payload ? JSON.stringify(payload) : '';
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = 'sha256=' + createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex');
    return fetch(`${base}/api/projects/${encodeURIComponent(zaloProjectId)}/${endpoint}`, {
      method,
      body: body || undefined,
      headers: {
        ...(body ? { 'content-type': 'application/json' } : {}),
        'x-webhook-timestamp': ts,
        'x-webhook-signature': sig,
      },
      signal: AbortSignal.timeout(20_000),
    });
  }
}
