import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { DriveStorageService } from './drive-storage.service';

export type DriveFileKind = 'STEP_PHOTO' | 'STEP_VIDEO' | 'ZALO' | 'OWNER' | 'INVOICE' | 'CLIP' | 'LABOR';

const RECENT_LIMIT = 30;

/**
 * V5 — Google Drive của chủ nhà nhìn từ 1 công trình: tài khoản, dung lượng, trạng thái quyền của
 * bot Zalo, số file theo loại, file tải lên gần đây và kiểm tra file đã bị xoá trên Drive. Mọi file
 * của công trình nằm trong Drive chủ nhà; app chỉ biết file do chính app/bot tạo (quyền drive.file).
 */
@Injectable()
export class ProjectDriveService {
  constructor(
    private prisma: PrismaService,
    private storage: DriveStorageService,
  ) {}

  private async load(projectId: string, userId: string) {
    const member = await this.prisma.projectMember.findUnique({ where: { projectId_userId: { projectId, userId } } });
    if (!member) throw new ForbiddenException('Bạn không thuộc dự án này');
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        name: true,
        driveAccountId: true,
        driveAccount: { select: { email: true, userId: true } },
        driveBotStatus: true,
        driveBotDetail: true,
        driveBotStatusAt: true,
        reportChannel: true,
      },
    });
    if (!project) throw new NotFoundException();
    return { member, project };
  }

  /** File gần đây của công trình, mới nhất trước. */
  private async recent(projectId: string, ownerIds: Set<string>) {
    const [evidence, materials, labor] = await Promise.all([
      this.prisma.evidence.findMany({
        where: { step: { phase: { projectId } } },
        orderBy: { createdAt: 'desc' },
        take: RECENT_LIMIT,
        select: {
          objectKey: true,
          type: true,
          source: true,
          createdAt: true,
          uploaderId: true,
          uploader: { select: { name: true } },
          step: { select: { name: true, phase: { select: { code: true } } } },
        },
      }),
      this.prisma.materialLogPhoto.findMany({
        where: { materialLog: { projectId } },
        orderBy: { createdAt: 'desc' },
        take: RECENT_LIMIT,
        select: {
          objectKey: true,
          kind: true,
          createdAt: true,
          materialLog: { select: { name: true, reportedBy: { select: { name: true } } } },
        },
      }),
      this.prisma.workforceReportPhoto.findMany({
        where: { report: { projectId } },
        orderBy: { createdAt: 'desc' },
        take: RECENT_LIMIT,
        select: { objectKey: true, createdAt: true, report: { select: { sentBy: { select: { name: true } } } } },
      }),
    ]);

    const rows: { fileId: string; kind: DriveFileKind; label: string; by: string; at: Date; video: boolean }[] = [
      ...evidence.map((e) => ({
        fileId: e.objectKey,
        kind: (e.source === 'ZALO'
          ? 'ZALO'
          : ownerIds.has(e.uploaderId)
            ? 'OWNER'
            : e.type === 'VIDEO'
              ? 'STEP_VIDEO'
              : 'STEP_PHOTO') as DriveFileKind,
        label: `${e.step.phase.code} · ${e.step.name}`,
        by: e.uploader.name,
        at: e.createdAt,
        video: e.type === 'VIDEO',
      })),
      ...materials.map((m) => ({
        fileId: m.objectKey,
        kind: (m.kind === 'CLIP' ? 'CLIP' : 'INVOICE') as DriveFileKind,
        label: m.materialLog.name,
        by: m.materialLog.reportedBy.name,
        at: m.createdAt,
        video: m.kind === 'CLIP',
      })),
      ...labor.map((l) => ({
        fileId: l.objectKey,
        kind: 'LABOR' as DriveFileKind,
        label: 'Ảnh chấm công',
        by: l.report.sentBy.name,
        at: l.createdAt,
        video: false,
      })),
    ];
    return rows.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, RECENT_LIMIT);
  }

  async overview(projectId: string, userId: string) {
    const { member, project } = await this.load(projectId, userId);
    const owners = await this.prisma.projectMember.findMany({ where: { projectId, role: 'OWNER' }, select: { userId: true } });
    const ownerIds = new Set(owners.map((o) => o.userId));

    let quota: { limit: number | null; usage: number } | null = null;
    let quotaError: string | null = null;
    if (project.driveAccountId) {
      try {
        quota = await this.storage.quota(project.driveAccountId);
      } catch (e) {
        quotaError = (e as Error).message;
      }
    }

    const [stepFiles, zaloFiles, invoices, clips, laborFiles] = await Promise.all([
      this.prisma.evidence.count({ where: { step: { phase: { projectId } }, source: 'APP' } }),
      this.prisma.evidence.count({ where: { step: { phase: { projectId } }, source: 'ZALO' } }),
      this.prisma.materialLogPhoto.count({ where: { materialLog: { projectId }, kind: 'INVOICE' } }),
      this.prisma.materialLogPhoto.count({ where: { materialLog: { projectId }, kind: 'CLIP' } }),
      this.prisma.workforceReportPhoto.count({ where: { report: { projectId } } }),
    ]);

    const full = !!quota?.limit && quota.usage >= quota.limit * 0.98;
    return {
      projectName: project.name,
      myRole: member.role,
      /** Chỉ chủ nhà (người kết nối Drive) kết nối lại / ngắt được. */
      canManage: member.role === 'OWNER' && (!project.driveAccount || project.driveAccount.userId === userId),
      connected: !!project.driveAccountId,
      email: project.driveAccount?.email ?? null,
      quota,
      quotaError,
      status: quotaError ? 'AUTH_LOST' : full ? 'FULL' : project.driveAccountId ? 'OK' : 'NOT_CONNECTED',
      bot:
        project.reportChannel === 'ZALO'
          ? { status: project.driveBotStatus, detail: project.driveBotDetail, at: project.driveBotStatusAt }
          : null,
      rootFolder: 'Homee',
      folders: ['Ảnh Zalo/<ngày>', '<hạng mục>/<ngày> — ảnh, video báo cáo bước', 'Vật tư/<ngày> — hoá đơn, clip kiểm tra', 'Nhân công/<ngày> — ảnh chấm công'],
      counts: { stepFiles, zaloFiles, invoices, clips, laborFiles },
      recent: (await this.recent(projectId, ownerIds)).map((r) => ({ ...r, at: r.at.toISOString() })),
    };
  }

  /** Kiểm tra file gần đây còn trên Drive không. */
  async check(projectId: string, userId: string) {
    const { project } = await this.load(projectId, userId);
    if (!project.driveAccountId) return { checked: 0, missing: [] as string[] };
    const ids = [...new Set((await this.recent(projectId, new Set())).map((r) => r.fileId))];
    const missing = await this.storage.missingFiles(project.driveAccountId, ids);
    return { checked: ids.length, missing };
  }
}
