import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHmac, timingSafeEqual } from 'crypto';
import { PROJECT_READ_ONLY, projectWritable } from '../billing/read-only.middleware';
import { PrismaService } from '../prisma/prisma.service';

/** Lệch giờ tối đa giữa bot và backend — quá mức này coi là phát lại (replay). */
const MAX_SKEW_SEC = 300;
const PAGE_SIZE = 50;
const MEDIA_KINDS = ['image', 'video', 'audio', 'file'];
const KINDS = new Set(['text', 'image', 'video', 'audio', 'file', 'sticker', 'link', 'location', 'other']);
const SOURCES = new Set(['live', 'backlog', 'history']);

/** Thân sự kiện bot gửi — xem WEBHOOK.md của zalo-nhom-drive. */
export interface WebhookEvent {
  id: string;
  event: 'message.created' | 'message.updated';
  created_at: string;
  resend?: boolean;
  data: {
    id: string;
    msg_id: string;
    project: { id: string; name: string };
    group: { id: string; name: string };
    sender: { uid: string; name: string; is_self?: boolean };
    kind: string;
    text?: string;
    quote?: { msg_id?: string; text?: string; sender_name?: string } | null;
    ts?: number;
    sent_at: string;
    source: string;
    recalled?: boolean;
    recalled_at?: string | null;
    files?: Array<Record<string, unknown>>;
  };
}

const str = (v: unknown, max = 2000): string => (typeof v === 'string' ? v.slice(0, max) : v == null ? '' : String(v).slice(0, max));
const date = (v: unknown): Date | null => {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

@Injectable()
export class ZaloService {
  private logger = new Logger(ZaloService.name);

  constructor(private prisma: PrismaService) {}

  // ── webhook ────────────────────────────────────────────────────────────────

  /** Kiểm chữ ký trên body gốc rồi trả sự kiện đã parse (controller chia theo loại sự kiện). */
  verifyAndParse(raw: Buffer | undefined, ts: string | undefined, sig: string | undefined): { event?: string; data?: any } {
    const secret = process.env.ZALO_WEBHOOK_SECRET ?? '';
    if (secret.length < 16) {
      // 503 để bot tự thử lại (tới 72 giờ) thay vì mất tin trong lúc chưa cấu hình xong.
      this.logger.error('Chưa đặt ZALO_WEBHOOK_SECRET — từ chối webhook Zalo');
      throw new ServiceUnavailableException('Zalo webhook chưa được cấu hình');
    }
    if (!raw?.length) throw new BadRequestException('Thiếu body');
    this.verifySignature(secret, raw, ts, sig);
    try {
      return JSON.parse(raw.toString('utf8'));
    } catch {
      throw new BadRequestException('Body không phải JSON');
    }
  }

  /** Upsert tin theo `data.id`. Trả 2xx = bot thôi gửi lại. */
  async handleMessage(ev: WebhookEvent) {
    const row = this.toRow(ev);
    const project = await this.prisma.project.findUnique({
      where: { zaloProjectId: row.zaloProjectId },
      select: { id: true },
    });
    // Gói hết hạn (chỉ đọc): ảnh/clip/tệp MỚI gửi vào nhóm không vào app (không tính báo cáo, không
    // hiện ở ảnh ngày). Tin chữ vẫn lưu; tin ảnh gửi từ trước khi hết hạn vẫn nhận cập nhật.
    // Trả 2xx để bot không gửi lại; gia hạn xong thì ảnh gửi sau đó vào lại bình thường.
    if (
      project &&
      (MEDIA_KINDS.includes(row.kind) || (row.files as unknown[]).length > 0) &&
      !(await projectWritable(this.prisma, project.id)) &&
      !(await this.prisma.zaloMessage.findUnique({ where: { id: row.id }, select: { id: true } }))
    ) {
      return { ok: true, ignored: PROJECT_READ_ONLY };
    }
    await this.upsert(row, project?.id ?? null);
    if (project && row.senderUid && !row.senderIsSelf) {
      await this.prisma.zaloSender.upsert({
        where: { projectId_uid: { projectId: project.id, uid: row.senderUid } },
        create: { projectId: project.id, uid: row.senderUid, name: row.senderName, lastSeen: row.sentAt },
        update: { name: row.senderName, lastSeen: row.sentAt },
      });
    }
    return { ok: true };
  }

  private verifySignature(secret: string, raw: Buffer, ts: string | undefined, sig: string | undefined) {
    const t = Number(ts);
    if (!ts || !Number.isFinite(t) || Math.abs(Date.now() / 1000 - t) > MAX_SKEW_SEC) {
      throw new UnauthorizedException('Timestamp sai hoặc quá hạn');
    }
    const want = Buffer.from(
      'sha256=' + createHmac('sha256', secret).update(`${ts}.`).update(raw).digest('hex'),
    );
    const got = Buffer.from(sig ?? '');
    if (got.length !== want.length || !timingSafeEqual(got, want)) {
      throw new UnauthorizedException('Sai chữ ký');
    }
  }

  private toRow(ev: WebhookEvent) {
    const d = ev.data;
    const id = str(d?.id, 100);
    const zaloProjectId = str(d?.project?.id, 64);
    const sentAt = date(d?.sent_at) ?? date(d?.ts);
    const eventAt = date(ev.created_at) ?? new Date();
    if (!id.startsWith('zalo:') || !zaloProjectId || !d?.group?.id || !sentAt) {
      throw new BadRequestException('Thiếu trường bắt buộc (data.id, project.id, group.id, sent_at)');
    }
    const files = (Array.isArray(d.files) ? d.files : []).slice(0, 50).map((f) => ({
      name: str(f.name, 300),
      mime: str(f.mime, 100),
      size: typeof f.size === 'number' ? f.size : null,
      status: str(f.status, 30),
      drive_file_id: f.drive_file_id ? str(f.drive_file_id, 200) : null,
      drive_url: f.drive_url ? str(f.drive_url, 500) : null,
      error: f.error ? str(f.error, 500) : null,
    }));
    return {
      id,
      msgId: str(d.msg_id, 64),
      zaloProjectId,
      zaloProjectName: str(d.project.name, 300),
      groupId: str(d.group.id, 64),
      groupName: str(d.group.name, 300),
      senderUid: str(d.sender?.uid, 64),
      senderName: str(d.sender?.name, 200),
      senderIsSelf: d.sender?.is_self === true,
      kind: KINDS.has(d.kind) ? d.kind : 'other',
      text: str(d.text, 10_000),
      quote: d.quote
        ? { msg_id: str(d.quote.msg_id, 64), text: str(d.quote.text, 2000), sender_name: str(d.quote.sender_name, 200) }
        : Prisma.DbNull,
      sentAt,
      source: SOURCES.has(d.source) ? d.source : 'live',
      recalled: d.recalled === true,
      recalledAt: date(d.recalled_at),
      files: files as Prisma.InputJsonValue,
      eventAt,
    };
  }

  /**
   * Bot gửi "ít nhất một lần" và không theo thứ tự: một `message.created` thử lại có thể tới SAU
   * `message.updated` của cùng tin. Chỉ ghi đè khi sự kiện mới hơn bản đang lưu.
   */
  private async upsert(row: ReturnType<ZaloService['toRow']>, projectId: string | null) {
    const { id, ...rest } = row;
    const data = { ...rest, projectId };
    for (let attempt = 0; attempt < 2; attempt++) {
      const existing = await this.prisma.zaloMessage.findUnique({ where: { id }, select: { eventAt: true } });
      if (existing && existing.eventAt > row.eventAt) return;
      try {
        if (existing) {
          await this.prisma.zaloMessage.updateMany({ where: { id, eventAt: { lte: row.eventAt } }, data });
        } else {
          await this.prisma.zaloMessage.create({ data: { id, ...data } });
        }
        return;
      } catch (e) {
        // Hai lần gửi cùng một tin tới cùng lúc → create thứ hai trùng khoá; vòng sau sẽ đi nhánh update.
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' && attempt === 0) continue;
        throw e;
      }
    }
  }

  // ── đọc cho thành viên dự án ────────────────────────────────────────────────

  async listForProject(projectId: string, userId: string, opts: { before?: string; mediaOnly?: boolean }) {
    const member = await this.prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId, userId } },
      select: { id: true },
    });
    if (!member) throw new ForbiddenException('Bạn không thuộc dự án này');
    const before = opts.before ? date(opts.before) : null;
    if (opts.before && !before) throw new BadRequestException('before phải là ngày giờ ISO');

    const items = await this.prisma.zaloMessage.findMany({
      where: {
        projectId,
        ...(before ? { sentAt: { lt: before } } : {}),
        ...(opts.mediaOnly ? { kind: { in: MEDIA_KINDS } } : {}),
      },
      orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
      take: PAGE_SIZE + 1,
      select: {
        id: true,
        groupName: true,
        senderName: true,
        senderIsSelf: true,
        kind: true,
        text: true,
        quote: true,
        sentAt: true,
        source: true,
        recalled: true,
        recalledAt: true,
        files: true,
      },
    });
    const hasMore = items.length > PAGE_SIZE;
    return { items: items.slice(0, PAGE_SIZE), hasMore };
  }

  // ── admin nối dự án ────────────────────────────────────────────────────────

  async listSources() {
    const groups = await this.prisma.zaloMessage.groupBy({
      by: ['zaloProjectId'],
      _count: { _all: true },
      _max: { sentAt: true },
      orderBy: { _max: { sentAt: 'desc' } },
    });
    const ids = groups.map((g) => g.zaloProjectId);
    const [latest, projects] = await Promise.all([
      this.prisma.zaloMessage.findMany({
        where: { zaloProjectId: { in: ids } },
        distinct: ['zaloProjectId'],
        orderBy: { sentAt: 'desc' },
        select: { zaloProjectId: true, zaloProjectName: true, groupName: true },
      }),
      this.prisma.project.findMany({
        where: { zaloProjectId: { in: ids } },
        select: { id: true, name: true, zaloProjectId: true },
      }),
    ]);
    return groups.map((g) => {
      const l = latest.find((x) => x.zaloProjectId === g.zaloProjectId);
      const p = projects.find((x) => x.zaloProjectId === g.zaloProjectId);
      return {
        zaloProjectId: g.zaloProjectId,
        zaloProjectName: l?.zaloProjectName ?? '',
        groupName: l?.groupName ?? '',
        messageCount: g._count._all,
        lastMessageAt: g._max.sentAt,
        project: p ? { id: p.id, name: p.name } : null,
      };
    });
  }

  /** Nối mã công trình bên bot với dự án Homee, gán lại các tin đã nhận trước đó. */
  async link(projectId: string, zaloProjectId: string) {
    const project = await this.prisma.project.findUnique({ where: { id: projectId }, select: { id: true } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án');
    const taken = await this.prisma.project.findUnique({ where: { zaloProjectId }, select: { id: true, name: true } });
    if (taken && taken.id !== projectId) {
      throw new ConflictException(`Mã ${zaloProjectId} đang nối với dự án "${taken.name}" — bỏ nối dự án đó trước`);
    }
    const [, , assigned] = await this.prisma.$transaction([
      this.prisma.project.update({ where: { id: projectId }, data: { zaloProjectId } }),
      // Dự án từng nối mã khác → các tin của mã cũ không còn thuộc dự án này.
      this.prisma.zaloMessage.updateMany({
        where: { projectId, zaloProjectId: { not: zaloProjectId } },
        data: { projectId: null },
      }),
      this.prisma.zaloMessage.updateMany({ where: { zaloProjectId }, data: { projectId } }),
    ]);
    return { ok: true, assigned: assigned.count };
  }

  async unlink(projectId: string) {
    const project = await this.prisma.project.findUnique({ where: { id: projectId }, select: { id: true } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án');
    await this.prisma.$transaction([
      this.prisma.project.update({ where: { id: projectId }, data: { zaloProjectId: null } }),
      this.prisma.zaloMessage.updateMany({ where: { projectId }, data: { projectId: null } }),
    ]);
    return { ok: true };
  }
}
