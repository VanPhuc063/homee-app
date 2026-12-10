import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EvidenceReview, Prisma, ProjectRole } from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectsService } from '../projects/projects.service';
import { WorkflowService } from './workflow.service';

const DAY_MS = 86_400_000;
/** Ngày theo giờ Việt Nam: 'YYYY-MM-DD' → [00:00, 24:00) GMT+7. */
function vnDayRange(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('Ngày không hợp lệ (YYYY-MM-DD)');
  const start = new Date(`${date}T00:00:00+07:00`);
  return { start, end: new Date(start.getTime() + DAY_MS) };
}
function vnDateKey(d: Date) {
  return new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
}

/** Ai được chấm Đạt/Cần sửa/Chưa đạt cho từng ảnh — chủ nhà và giám sát (thầu không tự chấm mình). */
const REVIEWERS: ProjectRole[] = ['OWNER', 'SUPERVISOR'];

const userSel = { select: { id: true, name: true } } as const;

/**
 * Tab "Báo cáo" kiểu nhật ký ảnh: đếm ảnh theo ngày (dải tuần), ảnh trong 1 ngày nhóm theo bước,
 * xem 1 ảnh với ghim + bình luận đánh số, đánh giá từng ảnh, và gửi "ảnh sau khi sửa" cho 1 ghim.
 * Ghim do chủ nhà/giám sát đặt tự sinh 1 Lỗi (Defect) → vào danh sách việc của thầu.
 */
@Injectable()
export class PhotoReportService {
  constructor(
    private prisma: PrismaService,
    private projects: ProjectsService,
    private notifications: NotificationsService,
    private workflow: WorkflowService,
  ) {}

  /** Số ảnh / clip theo từng ngày trong khoảng [from, to] (giờ VN) — cho dải tuần trên cùng. */
  async dayCounts(projectId: string, userId: string, from: string, to: string) {
    await this.projects.requireMember(projectId, userId);
    const start = vnDayRange(from).start;
    const end = vnDayRange(to).end;
    if (end.getTime() - start.getTime() > 62 * DAY_MS) throw new BadRequestException('Khoảng ngày tối đa 62 ngày');
    const rows = await this.prisma.evidence.findMany({
      where: { step: { phase: { projectId } }, createdAt: { gte: start, lt: end } },
      select: { createdAt: true, type: true },
    });
    const map = new Map<string, { date: string; photos: number; clips: number }>();
    for (const r of rows) {
      const key = vnDateKey(r.createdAt);
      const cur = map.get(key) ?? { date: key, photos: 0, clips: 0 };
      if (r.type === 'VIDEO') cur.clips++;
      else cur.photos++;
      map.set(key, cur);
    }
    return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
  }

  /** Ảnh của 1 ngày — trả phẳng (mobile tự nhóm "Theo bước" / "Theo giờ"), kèm thông tin bước. */
  async day(projectId: string, userId: string, date: string) {
    const me = await this.projects.requireMember(projectId, userId);
    const { start, end } = vnDayRange(date);
    const dayOnly = new Date(`${date}T00:00:00.000Z`);
    // R4 — nhóm "Vật tư & nhân công": hoá đơn, clip kiểm tra vật tư và ảnh chấm công trong ngày.
    // Không lộ đơn giá; đội trưởng không thấy hoá đơn (giống màn Vật tư).
    const [members, materials, labor] = await Promise.all([
      this.prisma.projectMember.findMany({ where: { projectId }, select: { userId: true, role: true } }),
      this.prisma.materialLog.findMany({
        where: { projectId, reportDate: dayOnly },
        select: {
          name: true,
          reportedBy: userSel,
          // Đội trưởng (thầu phụ) không xem hoá đơn — giống màn Vật tư; clip kiểm tra thì vẫn xem.
          photos: {
            where: me.role === 'SUB_CONTRACTOR' ? { kind: 'CLIP' } : undefined,
            select: { id: true, objectKey: true, kind: true, createdAt: true, takenAt: true, durationSec: true },
          },
        },
      }),
      this.prisma.workforceReport.findMany({
        where: { projectId, date: dayOnly },
        select: { presentCount: true, sentBy: userSel, photos: { select: { id: true, objectKey: true, createdAt: true, takenAt: true } } },
      }),
    ]);
    const roleOf = new Map(members.map((m) => [m.userId, m.role]));
    const extras = [
      ...materials.flatMap((m) =>
        m.photos.map((p) => ({
          id: p.id,
          kind: p.kind === 'CLIP' ? ('MATERIAL_CLIP' as const) : ('INVOICE' as const),
          objectKey: p.objectKey,
          createdAt: p.createdAt,
          takenAt: p.takenAt,
          label: p.kind === 'CLIP' ? `Clip kiểm tra · ${m.name}` : `Hoá đơn · ${m.name}`,
          durationSec: p.durationSec,
          uploader: m.reportedBy,
        })),
      ),
      ...labor.flatMap((r) =>
        r.photos.map((p) => ({
          id: p.id,
          kind: 'LABOR' as const,
          objectKey: p.objectKey,
          createdAt: p.createdAt,
          takenAt: p.takenAt,
          label: `Chấm công · ${r.presentCount} thợ`,
          durationSec: null,
          uploader: r.sentBy,
        })),
      ),
    ].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const items = await this.prisma.evidence.findMany({
      where: { step: { phase: { projectId } }, createdAt: { gte: start, lt: end } },
      orderBy: { createdAt: 'asc' },
      include: {
        uploader: userSel,
        step: { select: { id: true, name: true, floorLabel: true, phase: { select: { code: true, name: true } } } },
        _count: { select: { comments: true } },
        // Ảnh này là "ảnh sau khi sửa" của ghim nào (để hiện nhãn "Ảnh sửa")
        fixFor: { select: { id: true } },
      },
    });
    return {
      date,
      photos: items.filter((e) => e.type === 'PHOTO').length,
      clips: items.filter((e) => e.type === 'VIDEO').length,
      items: items.map((e) => ({
        id: e.id,
        type: e.type,
        objectKey: e.objectKey,
        thumbKey: e.thumbKey,
        createdAt: e.createdAt,
        takenAt: e.takenAt,
        source: e.source,
        locationTag: e.locationTag,
        review: e.review,
        commentCount: e._count.comments,
        isFixPhoto: e.fixFor.length > 0,
        uploader: e.uploader,
        uploaderRole: roleOf.get(e.uploaderId) ?? null,
        step: {
          id: e.step.id,
          name: e.step.name,
          floorLabel: e.step.floorLabel,
          phaseCode: e.step.phase.code,
          phaseName: e.step.phase.name,
        },
      })),
      extras,
    };
  }

  private async getEvidenceOrThrow(evidenceId: string) {
    const e = await this.prisma.evidence.findUnique({
      where: { id: evidenceId },
      include: { step: { include: { phase: { select: { projectId: true, code: true, name: true } } } } },
    });
    if (!e) throw new NotFoundException('Không tìm thấy ảnh');
    return e;
  }

  /** 1 ảnh: thông tin, vị trí "Ảnh x/y" trong ngày, ghim + bình luận (trả lời lồng 1 cấp). */
  async detail(evidenceId: string, userId: string) {
    const base = await this.getEvidenceOrThrow(evidenceId);
    const projectId = base.step.phase.projectId;
    const me = await this.projects.requireMember(projectId, userId);

    const evidence = await this.prisma.evidence.findUniqueOrThrow({
      where: { id: evidenceId },
      include: {
        uploader: userSel,
        reviewedBy: userSel,
        comments: {
          where: { parentId: null },
          orderBy: { createdAt: 'asc' },
          include: {
            author: userSel,
            fixEvidence: { select: { id: true, objectKey: true, createdAt: true, uploader: userSel } },
            defect: { select: { id: true, status: true } },
            replies: { orderBy: { createdAt: 'asc' }, include: { author: userSel } },
          },
        },
      },
    });

    // Vị trí trong ngày: "Ảnh 3/14"
    const { start, end } = vnDayRange(vnDateKey(evidence.createdAt));
    const dayIds = await this.prisma.evidence.findMany({
      where: { step: { phase: { projectId } }, createdAt: { gte: start, lt: end } },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    const idx = dayIds.findIndex((d) => d.id === evidenceId);

    const members = await this.prisma.projectMember.findMany({
      where: { projectId },
      select: { userId: true, role: true, user: { select: { name: true } } },
    });
    const roleOf = new Map(members.map((m) => [m.userId, m.role]));
    const withRole = <T extends { id: string; name: string }>(u: T) => ({ ...u, role: roleOf.get(u.id) ?? null });

    // "Người" được tag: người chụp + mọi người được @ trong bình luận của ảnh
    const allBodies = evidence.comments.flatMap((c) => [c.body, ...c.replies.map((r) => r.body)]).join('\n');
    const people = members
      .filter((m) => m.userId === evidence.uploaderId || (m.user.name && allBodies.includes(`@${m.user.name}`)))
      .map((m) => ({ id: m.userId, name: m.user.name, role: m.role }));

    return {
      id: evidence.id,
      type: evidence.type,
      objectKey: evidence.objectKey,
      createdAt: evidence.createdAt,
      takenAt: evidence.takenAt,
      source: evidence.source,
      locationTag: evidence.locationTag,
      review: evidence.review,
      reviewedAt: evidence.reviewedAt,
      reviewedBy: evidence.reviewedBy,
      uploader: withRole(evidence.uploader),
      step: {
        id: base.step.id,
        name: base.step.name,
        floorLabel: base.step.floorLabel,
        phaseCode: base.step.phase.code,
        phaseName: base.step.phase.name,
      },
      projectId,
      position: { index: idx + 1, total: dayIds.length, prevId: dayIds[idx - 1]?.id ?? null, nextId: dayIds[idx + 1]?.id ?? null },
      people,
      myRole: me.role,
      canReview: REVIEWERS.includes(me.role),
      members: members.map((m) => ({ id: m.userId, name: m.user.name, role: m.role })),
      comments: evidence.comments.map((c) => ({
        id: c.id,
        body: c.body,
        createdAt: c.createdAt,
        pinX: c.pinX,
        pinY: c.pinY,
        pinNo: c.pinNo,
        resolvedAt: c.resolvedAt,
        defect: c.defect,
        fixEvidence: c.fixEvidence,
        author: withRole(c.author),
        replies: c.replies.map((r) => ({ id: r.id, body: r.body, createdAt: r.createdAt, author: withRole(r.author) })),
      })),
    };
  }

  async review(evidenceId: string, userId: string, review: EvidenceReview | null) {
    const e = await this.getEvidenceOrThrow(evidenceId);
    await this.projects.requireMember(e.step.phase.projectId, userId, REVIEWERS);
    return this.prisma.evidence.update({
      where: { id: evidenceId },
      data: { review, reviewedById: review ? userId : null, reviewedAt: review ? new Date() : null },
      select: { id: true, review: true, reviewedAt: true },
    });
  }

  async setLocation(evidenceId: string, userId: string, locationTag: string | null) {
    const e = await this.getEvidenceOrThrow(evidenceId);
    await this.projects.requireMember(e.step.phase.projectId, userId);
    const tag = locationTag?.trim().slice(0, 40) || null;
    return this.prisma.evidence.update({ where: { id: evidenceId }, data: { locationTag: tag }, select: { id: true, locationTag: true } });
  }

  /**
   * Bình luận trên ảnh. Có pinX/pinY → là 1 ghim (đánh số tiếp theo trong ảnh); ghim của chủ nhà /
   * giám sát tự thành 1 Lỗi cho thầu và đổi ảnh sang "Cần sửa" nếu chưa ai chấm.
   * Có parentId → là câu trả lời (luôn gắn vào bình luận gốc, không lồng nhiều cấp).
   */
  async addComment(
    evidenceId: string,
    userId: string,
    dto: { body: string; pinX?: number; pinY?: number; parentId?: string },
  ) {
    const body = dto.body?.trim();
    if (!body) throw new BadRequestException('Nội dung bình luận trống');
    const e = await this.getEvidenceOrThrow(evidenceId);
    const projectId = e.step.phase.projectId;
    const me = await this.projects.requireMember(projectId, userId);

    let parentId: string | undefined;
    if (dto.parentId) {
      const parent = await this.prisma.comment.findUnique({ where: { id: dto.parentId } });
      if (!parent || parent.evidenceId !== evidenceId) throw new BadRequestException('Bình luận gốc không hợp lệ');
      parentId = parent.parentId ?? parent.id;
    }
    const isPin = !parentId && dto.pinX != null && dto.pinY != null;
    const clamp = (v: number) => Math.min(1, Math.max(0, v));

    const comment = await this.prisma.$transaction(async (tx) => {
      let pinNo: number | undefined;
      if (isPin) {
        const agg = await tx.comment.aggregate({ where: { evidenceId }, _max: { pinNo: true } });
        pinNo = (agg._max.pinNo ?? 0) + 1;
      }
      return tx.comment.create({
        data: {
          stepId: e.stepId,
          evidenceId,
          authorId: userId,
          body,
          parentId,
          pinX: isPin ? clamp(dto.pinX!) : undefined,
          pinY: isPin ? clamp(dto.pinY!) : undefined,
          pinNo,
        },
        include: { author: userSel },
      });
    });

    if (isPin && REVIEWERS.includes(me.role)) {
      await this.workflow.createDefect(projectId, userId, {
        title: `Ghim ${comment.pinNo} · ${e.step.phase.code} ${e.step.phase.name}: ${body.slice(0, 140)}`,
        stepId: e.stepId,
        evidenceId,
        commentId: comment.id,
      });
      if (!e.review) {
        await this.prisma.evidence.update({
          where: { id: evidenceId },
          data: { review: 'NEEDS_FIX', reviewedById: userId, reviewedAt: new Date() },
        });
      }
    }

    await this.notifications.notifyMentions(projectId, userId, body, {
      title: `${comment.author.name} đã tag bạn`,
      body: `Ảnh "${e.step.name}": ${body.slice(0, 120)}`,
      type: 'MENTION',
      data: { evidenceId, stepId: e.stepId },
    });
    return comment;
  }

  /** Thầu gửi "ảnh sau khi sửa" cho 1 ghim: upload như ảnh báo cáo của bước, rồi gắn vào ghim. */
  async uploadFixPhoto(
    commentId: string,
    userId: string,
    file: { originalname: string; mimetype: string; buffer: Buffer } | undefined,
  ) {
    const pin = await this.prisma.comment.findUnique({
      where: { id: commentId },
      include: { defect: true, step: { include: { phase: { select: { projectId: true } } } } },
    });
    if (!pin || pin.pinNo == null) throw new NotFoundException('Không tìm thấy điểm ghim');
    const member = await this.projects.requireMember(pin.step.phase.projectId, userId);
    if (member.role !== 'MAIN_CONTRACTOR' && member.role !== 'SUB_CONTRACTOR') {
      throw new ForbiddenException('Chỉ thầu gửi ảnh sau khi sửa');
    }
    const fix = await this.workflow.uploadEvidence(pin.stepId, userId, file, { type: 'PHOTO' });
    await this.linkFix(pin.id, fix.id);
    if (pin.defect && pin.defect.status === 'OPEN') {
      await this.workflow.updateDefect(pin.defect.id, userId, 'FIXED');
    }
    if (pin.authorId !== userId) {
      await this.notifications.notifyUser(pin.authorId, {
        title: 'Đã có ảnh sau khi sửa',
        body: `Ghim ${pin.pinNo}: ${pin.body.slice(0, 100)}`,
        type: 'MENTION',
        data: { evidenceId: pin.evidenceId },
      });
    }
    return fix;
  }

  private linkFix(commentId: string, fixEvidenceId: string, tx: Prisma.TransactionClient = this.prisma) {
    return tx.comment.update({ where: { id: commentId }, data: { fixEvidenceId, resolvedAt: new Date() } });
  }
}
