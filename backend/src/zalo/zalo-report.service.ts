import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EvidenceType, Prisma } from '@prisma/client';
import { DriveStorageService } from '../google-drive/drive-storage.service';
import { PlanChangeService } from '../plan-change/plan-change.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectsService } from '../projects/projects.service';
import { SchedulingService } from '../scheduling/scheduling.service';
import { WorkflowService } from '../workflow/workflow.service';
import { DraftItem, groupMessages } from './zalo-commands';
import { fmtDayMonth, isValidDate, vnDate, vnDayRange } from './report-day.util';

export interface PlanItem {
  no: number;
  stepId: string;
  name: string;
  phaseCode?: string;
}

interface ZaloFile {
  name?: string;
  mime?: string;
  status?: string;
  drive_file_id?: string | null;
  drive_url?: string | null;
}

const MAX_PLAN_ITEMS = 20;
const EDITABLE_KINDS = new Set(['STEP', 'NEW_SUBSTEP', 'IGNORED']);

/**
 * Z4/Z5 — biến tin nhóm Zalo trong ngày thành ảnh báo cáo bước. Bộ xếp tự động chạy lại mỗi lần
 * mở màn (và lúc 21:00); mục thầu đã chỉnh tay hoặc đã cập nhật thì giữ nguyên.
 */
@Injectable()
export class ZaloReportService {
  private logger = new Logger(ZaloReportService.name);

  constructor(
    private prisma: PrismaService,
    private projects: ProjectsService,
    private scheduling: SchedulingService,
    private workflow: WorkflowService,
    private planChange: PlanChangeService,
    private driveStorage: DriveStorageService,
  ) {}

  // ── danh sách việc hôm nay (Z5) ────────────────────────────────────────────

  /** Danh sách việc đánh số của ngày; chưa có thì app tự soạn (việc chưa xong + việc theo tiến độ). */
  async ensurePlan(projectId: string, date: string): Promise<{ items: PlanItem[]; auto: boolean }> {
    const existing = await this.prisma.zaloDayPlan.findUnique({ where: { projectId_date: { projectId, date } } });
    if (existing) return { items: existing.items as unknown as PlanItem[], auto: existing.auto };

    const phases = await this.prisma.phase.findMany({
      where: { projectId },
      orderBy: { order: 'asc' },
      select: { code: true, steps: { orderBy: { order: 'asc' }, select: { id: true, name: true, status: true, dailyLogActive: true } } },
    });
    const steps = phases.flatMap((p) => p.steps.map((s) => ({ ...s, phaseCode: p.code })));
    const byId = new Map(steps.map((s) => [s.id, s]));
    const open = (id: string) => {
      const s = byId.get(id);
      return !!s && s.status !== 'APPROVED';
    };

    const prev = await this.prisma.zaloDayPlan.findFirst({
      where: { projectId, date: { lt: date } },
      orderBy: { date: 'desc' },
    });
    const ids: string[] = [];
    const push = (id: string) => {
      if (open(id) && !ids.includes(id)) ids.push(id);
    };
    ((prev?.items as unknown as PlanItem[]) ?? []).forEach((i) => push(i.stepId));
    steps.filter((s) => s.dailyLogActive).forEach((s) => push(s.id));
    const planned = await this.scheduling.plannedStepIdsOn(projectId, date).catch(() => [] as string[]);
    planned.filter((id) => ['OPEN', 'REJECTED'].includes(byId.get(id)?.status ?? '')).forEach(push);

    const items: PlanItem[] = ids.slice(0, MAX_PLAN_ITEMS).map((id, i) => ({
      no: i + 1,
      stepId: id,
      name: byId.get(id)!.name,
      phaseCode: byId.get(id)!.phaseCode,
    }));
    try {
      await this.prisma.zaloDayPlan.create({
        data: { projectId, date, items: items as unknown as Prisma.InputJsonValue, auto: true },
      });
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
      return this.ensurePlan(projectId, date);
    }
    return { items, auto: true };
  }

  /** Thầu sửa danh sách việc (thêm/bỏ/đổi thứ tự) — số thứ tự đánh lại theo thứ tự gửi lên. */
  async savePlan(projectId: string, userId: string, date: string, stepIds: string[]) {
    await this.requireReporter(projectId, userId);
    if (!isValidDate(date)) throw new BadRequestException('date phải dạng YYYY-MM-DD');
    const unique = [...new Set(stepIds)].slice(0, MAX_PLAN_ITEMS);
    const steps = await this.prisma.step.findMany({
      where: { id: { in: unique }, phase: { projectId } },
      select: { id: true, name: true, phase: { select: { code: true } } },
    });
    if (steps.length !== unique.length) throw new BadRequestException('Có bước không thuộc dự án');
    const byId = new Map(steps.map((s) => [s.id, s]));
    const items: PlanItem[] = unique.map((id, i) => ({
      no: i + 1,
      stepId: id,
      name: byId.get(id)!.name,
      phaseCode: byId.get(id)!.phase.code,
    }));
    await this.prisma.zaloDayPlan.upsert({
      where: { projectId_date: { projectId, date } },
      create: { projectId, date, items: items as unknown as Prisma.InputJsonValue, auto: false },
      update: { items: items as unknown as Prisma.InputJsonValue, auto: false },
    });
    // Số thứ tự đổi → xếp lại các lô chưa chỉnh tay theo danh sách mới.
    await this.rebuild(projectId, date);
    return this.getDay(projectId, userId, date);
  }

  planText(projectName: string, date: string, items: PlanItem[]): string {
    const lines = [`VIỆC HÔM NAY ${fmtDayMonth(date)} — ${projectName}`];
    if (!items.length) lines.push('(Chưa có việc nào trong danh sách)');
    items.forEach((i) => lines.push(`${i.no}. ${i.name}`));
    lines.push(
      '',
      'Gửi ảnh rồi gõ SỐ việc:',
      '"2" = ảnh việc 2 · "2 xong" = xong việc 2',
      '"4 + tên việc" = việc ngoài danh sách · "nghỉ + lý do"',
    );
    return lines.join('\n');
  }

  // ── gom lô + xếp bước ──────────────────────────────────────────────────────

  async rebuild(projectId: string, date: string) {
    const { start, end } = vnDayRange(date);
    const [messages, plan, existing, senders, owners] = await Promise.all([
      this.prisma.zaloMessage.findMany({
        where: { projectId, sentAt: { gte: start, lt: end }, recalled: false, senderIsSelf: false },
        orderBy: [{ sentAt: 'asc' }, { id: 'asc' }],
        select: { id: true, msgId: true, senderUid: true, senderName: true, kind: true, text: true, quote: true, sentAt: true },
      }),
      this.ensurePlan(projectId, date),
      this.prisma.zaloReportItem.findMany({ where: { projectId, date } }),
      this.prisma.zaloSender.findMany({ where: { projectId }, select: { uid: true, userId: true } }),
      this.prisma.projectMember.findMany({ where: { projectId, role: 'OWNER' }, select: { userId: true } }),
    ]);
    const ownerIds = new Set(owners.map((o) => o.userId));
    const ownerUids = new Set(senders.filter((s) => s.userId && ownerIds.has(s.userId)).map((s) => s.uid));
    const planByNo = new Map(plan.items.map((i) => [i.no, i]));

    const drafts = groupMessages(
      messages.map((m) => ({
        id: m.id,
        msgId: m.msgId,
        senderUid: m.senderUid,
        senderName: m.senderName,
        kind: m.kind,
        text: m.text,
        quoteMsgId: (m.quote as { msg_id?: string } | null)?.msg_id || null,
        sentAt: m.sentAt,
      })),
    );

    const existingById = new Map(existing.map((e) => [e.id, e]));
    const lockedMsgIds = new Set(existing.filter((e) => e.appliedAt).flatMap((e) => e.messageIds));
    const seen = new Set<string>();

    for (const d of drafts) {
      // Ảnh đã cập nhật vào app rồi thì không đưa lại; ảnh mới tới thêm vào lô cũ thành lô riêng.
      const fresh = d.messageIds.filter((id) => !lockedMsgIds.has(id));
      if (d.messageIds.length && !fresh.length) {
        seen.add(d.id);
        continue;
      }
      const draft: DraftItem = fresh.length === d.messageIds.length ? d : { ...d, id: fresh[0], messageIds: fresh };
      seen.add(draft.id);
      const prev = existingById.get(draft.id);
      if (prev?.appliedAt) continue;
      if (prev?.manual) {
        if (draft.messageIds.some((id) => !prev.messageIds.includes(id))) {
          await this.prisma.zaloReportItem.update({
            where: { id: prev.id },
            data: { messageIds: [...new Set([...prev.messageIds, ...draft.messageIds])] },
          });
        }
        continue;
      }
      const resolved = this.resolve(draft, planByNo, ownerUids);
      const data = {
        projectId,
        date,
        senderUid: draft.senderUid,
        senderName: draft.senderName,
        messageIds: draft.messageIds,
        command: draft.command,
        firstAt: draft.firstAt,
        ...resolved,
      };
      await this.prisma.zaloReportItem.upsert({ where: { id: draft.id }, create: { id: draft.id, ...data }, update: data });
    }

    const stale = existing.filter((e) => !seen.has(e.id) && !e.manual && !e.appliedAt).map((e) => e.id);
    if (stale.length) await this.prisma.zaloReportItem.deleteMany({ where: { id: { in: stale } } });
  }

  private resolve(d: DraftItem, planByNo: Map<number, PlanItem>, ownerUids: Set<string>) {
    const base = { kind: 'UNSORTED', taskNo: null as number | null, stepId: null as string | null, markDone: false, newStepName: null as string | null, note: null as string | null };
    if (ownerUids.has(d.senderUid) && d.messageIds.length) {
      return { ...base, kind: 'IGNORED', note: 'Ảnh chủ nhà gửi — không tính báo cáo của thầu' };
    }
    const cmd = d.cmd;
    if (!cmd) return base;
    if (cmd.type === 'DAY_OFF') return { ...base, kind: 'DAY_OFF', note: cmd.reason || 'Không ghi lý do' };
    const task = planByNo.get(cmd.no);
    if (!task) return { ...base, taskNo: cmd.no, note: `Không có việc số ${cmd.no} trong danh sách hôm nay` };
    if (cmd.type === 'NEW_SUBSTEP') {
      return { ...base, kind: 'NEW_SUBSTEP', taskNo: cmd.no, stepId: task.stepId, newStepName: cmd.name };
    }
    return { ...base, kind: 'STEP', taskNo: cmd.no, stepId: task.stepId, markDone: cmd.done };
  }

  // ── màn Cập nhật từ Zalo (Z4) ──────────────────────────────────────────────

  async getDay(projectId: string, userId: string, dateParam?: string) {
    await this.projects.requireMember(projectId, userId);
    const date = isValidDate(dateParam) ? dateParam : vnDate();
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { name: true, zaloProjectId: true },
    });
    if (!project) throw new NotFoundException();
    if (project.zaloProjectId) await this.rebuild(projectId, date);
    const plan = await this.ensurePlan(projectId, date);

    const [items, steps] = await Promise.all([
      this.prisma.zaloReportItem.findMany({ where: { projectId, date }, orderBy: { firstAt: 'asc' } }),
      this.prisma.step.findMany({
        where: { phase: { projectId }, status: { not: 'APPROVED' } },
        orderBy: [{ phase: { order: 'asc' } }, { order: 'asc' }],
        select: { id: true, name: true, status: true, phase: { select: { code: true, name: true } } },
      }),
    ]);
    const msgIds = items.flatMap((i) => i.messageIds);
    const messages = msgIds.length
      ? await this.prisma.zaloMessage.findMany({
          where: { id: { in: msgIds } },
          select: { id: true, kind: true, files: true, sentAt: true },
        })
      : [];
    const msgById = new Map(messages.map((m) => [m.id, m]));
    const stepById = new Map(
      (await this.prisma.step.findMany({
        where: { id: { in: items.map((i) => i.stepId).filter((x): x is string => !!x) } },
        select: { id: true, name: true, phase: { select: { code: true } } },
      })).map((s) => [s.id, s]),
    );

    const out = items.map((i) => ({
      id: i.id,
      kind: i.kind,
      senderName: i.senderName,
      command: i.command,
      taskNo: i.taskNo,
      stepId: i.stepId,
      stepName: i.stepId ? stepById.get(i.stepId)?.name ?? null : null,
      phaseCode: i.stepId ? stepById.get(i.stepId)?.phase.code ?? null : null,
      markDone: i.markDone,
      newStepName: i.newStepName,
      note: i.note,
      manual: i.manual,
      firstAt: i.firstAt,
      appliedAt: i.appliedAt,
      result: i.result,
      media: i.messageIds.flatMap((id) => {
        const m = msgById.get(id);
        if (!m) return [];
        return ((m.files as unknown as ZaloFile[]) ?? []).map((f) => ({
          kind: m.kind,
          driveFileId: f.drive_file_id ?? null,
          url: f.drive_url ?? null,
          status: f.status ?? null,
          sentAt: m.sentAt,
        }));
      }),
    }));
    const pending = out.filter((i) => !i.appliedAt);
    return {
      date,
      linked: !!project.zaloProjectId,
      plan: { items: plan.items, auto: plan.auto, text: this.planText(project.name, date, plan.items) },
      items: out,
      counts: {
        total: out.length,
        unsorted: pending.filter((i) => i.kind === 'UNSORTED').length,
        pending: pending.length,
      },
      summaryText: this.summaryText(project.name, date, plan.items, out),
      steps: steps.map((s) => ({ id: s.id, name: s.name, status: s.status, phaseCode: s.phase.code, phaseName: s.phase.name })),
    };
  }

  /** Tin tổng kết để thầu copy dán vào nhóm (bot không được gửi tin). */
  private summaryText(
    projectName: string,
    date: string,
    plan: PlanItem[],
    items: { kind: string; stepId: string | null; markDone: boolean; media: unknown[]; newStepName: string | null; taskNo: number | null; senderName: string; note: string | null }[],
  ): string {
    const lines = [`TỔNG KẾT ${fmtDayMonth(date)} — ${projectName}`];
    for (const p of plan) {
      // Ảnh của bước nhỏ mới tạm giữ ở bước cha nên cũng tính cho việc cha.
      const mine = items.filter((i) => i.stepId === p.stepId && (i.kind === 'STEP' || i.kind === 'NEW_SUBSTEP'));
      const photos = mine.reduce((n, i) => n + i.media.length, 0);
      const done = mine.some((i) => i.markDone);
      lines.push(`${p.no}. ${p.name}: ${photos ? `${photos} ảnh` : 'chưa có ảnh'}${done ? ', xong' : ''}`);
    }
    const subs = items.filter((i) => i.kind === 'NEW_SUBSTEP');
    if (subs.length) lines.push(`Việc ngoài danh sách (chờ chủ nhà duyệt): ${subs.map((s) => s.newStepName).join('; ')}`);
    const offs = items.filter((i) => i.kind === 'DAY_OFF');
    if (offs.length) lines.push(`Báo nghỉ: ${offs.map((o) => `${o.senderName} (${o.note})`).join('; ')}`);
    const unsorted = items.filter((i) => i.kind === 'UNSORTED').length;
    if (unsorted) lines.push(`${unsorted} lô ảnh chưa ghi số việc — thầu đang xếp.`);
    return lines.join('\n');
  }

  async editItem(
    itemId: string,
    userId: string,
    dto: { kind?: string; stepId?: string | null; markDone?: boolean; newStepName?: string | null },
  ) {
    const item = await this.prisma.zaloReportItem.findUnique({ where: { id: itemId } });
    if (!item) throw new NotFoundException('Không thấy mục này');
    await this.requireReporter(item.projectId, userId);
    if (item.appliedAt) throw new BadRequestException('Mục này đã cập nhật vào app');
    const kind = dto.kind ?? (item.kind === 'UNSORTED' ? 'STEP' : item.kind);
    if (!EDITABLE_KINDS.has(kind)) throw new BadRequestException('kind phải là STEP, NEW_SUBSTEP hoặc IGNORED');
    const stepId = dto.stepId === undefined ? item.stepId : dto.stepId;
    if (kind !== 'IGNORED') {
      if (!stepId) throw new BadRequestException('Cần chọn bước');
      const step = await this.prisma.step.findFirst({ where: { id: stepId, phase: { projectId: item.projectId } } });
      if (!step) throw new BadRequestException('Bước không thuộc dự án');
    }
    const newStepName = kind === 'NEW_SUBSTEP' ? String(dto.newStepName ?? item.newStepName ?? '').trim().slice(0, 120) : null;
    if (kind === 'NEW_SUBSTEP' && !newStepName) throw new BadRequestException('Cần tên bước nhỏ mới');
    await this.prisma.zaloReportItem.update({
      where: { id: itemId },
      data: {
        kind,
        stepId: kind === 'IGNORED' ? null : stepId,
        markDone: kind === 'STEP' ? dto.markDone ?? item.markDone : false,
        newStepName,
        manual: true,
        note: kind === 'IGNORED' ? 'Không phải báo cáo' : item.note,
      },
    });
    return { ok: true };
  }

  /** "Xong · cập nhật app": tạo ảnh báo cáo bước, nộp bước "xong", gửi chủ nhà duyệt bước nhỏ mới. */
  async apply(projectId: string, userId: string, date: string) {
    await this.requireReporter(projectId, userId);
    if (!isValidDate(date)) throw new BadRequestException('date phải dạng YYYY-MM-DD');
    await this.rebuild(projectId, date);
    const items = await this.prisma.zaloReportItem.findMany({
      where: { projectId, date, appliedAt: null },
      orderBy: { firstAt: 'asc' },
    });
    const unsorted = items.filter((i) => i.kind === 'UNSORTED').length;
    if (unsorted) throw new BadRequestException(`Còn ${unsorted} lô ảnh chưa rõ bước — chọn bước hoặc "Không phải báo cáo" trước`);

    const messages = await this.prisma.zaloMessage.findMany({
      where: { id: { in: items.flatMap((i) => i.messageIds) } },
      select: { id: true, kind: true, files: true, sentAt: true },
    });
    const msgById = new Map(messages.map((m) => [m.id, m]));
    let evidences = 0;
    let waiting = 0;
    const sharedFileIds: string[] = [];
    const errors: string[] = [];

    for (const item of items) {
      const files = item.messageIds.flatMap((id) => {
        const m = msgById.get(id);
        return m ? ((m.files as unknown as ZaloFile[]) ?? []).map((f) => ({ ...f, kind: m.kind, sentAt: m.sentAt })) : [];
      });
      const needsMedia = item.kind === 'STEP' || item.kind === 'NEW_SUBSTEP';
      if (needsMedia && files.some((f) => !f.drive_file_id && f.status !== 'failed' && f.status !== 'skipped')) {
        // Bot chưa đẩy xong ảnh lên Drive — để lần cập nhật sau.
        waiting++;
        continue;
      }
      const result: { evidenceIds: string[]; planChangeId?: string; error?: string } = { evidenceIds: [] };
      if (needsMedia && item.stepId) {
        for (const f of files.filter((x) => x.drive_file_id)) {
          const ev = await this.prisma.evidence.create({
            data: {
              stepId: item.stepId,
              uploaderId: userId,
              type: (f.kind === 'video' ? 'VIDEO' : 'PHOTO') as EvidenceType,
              objectKey: f.drive_file_id!,
              takenAt: f.sentAt,
              createdAt: f.sentAt,
              source: 'ZALO',
            },
          });
          result.evidenceIds.push(ev.id);
          sharedFileIds.push(f.drive_file_id!);
          evidences++;
        }
      }
      if (item.kind === 'STEP' && item.markDone && item.stepId) {
        await this.workflow.submitStep(item.stepId, userId).catch((e: Error) => {
          result.error = `Chưa nộp được bước: ${e.message}`;
          errors.push(result.error);
        });
      }
      if (item.kind === 'NEW_SUBSTEP' && item.stepId && item.newStepName) {
        const parent = await this.prisma.step.findUnique({ where: { id: item.stepId }, select: { phaseId: true } });
        try {
          const req = await this.planChange.request(projectId, userId, {
            type: 'ADD_STEP',
            payload: { phaseId: parent!.phaseId, name: item.newStepName },
            note: `Từ nhóm Zalo (${item.senderName}, ${fmtDayMonth(date)}): "${item.command ?? item.newStepName}". Ảnh tạm giữ ở bước cha.`,
          });
          result.planChangeId = (req as { id?: string })?.id;
        } catch (e) {
          result.error = `Chưa gửi được đề xuất bước nhỏ: ${(e as Error).message}`;
          errors.push(result.error);
        }
      }
      await this.prisma.zaloReportItem.update({
        where: { id: item.id },
        data: { appliedAt: new Date(), result: result as unknown as Prisma.InputJsonValue },
      });
    }
    // Bot tải ảnh lên Drive chủ nhà nhưng không mở link xem — mở để thành viên xem được trong app.
    const project = await this.prisma.project.findUnique({ where: { id: projectId }, select: { driveAccountId: true } });
    if (project?.driveAccountId && sharedFileIds.length) {
      await this.driveStorage.shareByLink(project.driveAccountId, sharedFileIds).catch(() => undefined);
    }
    return { ok: true, evidences, waiting, errors };
  }

  async pendingCount(projectId: string, date: string) {
    return this.prisma.zaloReportItem.count({ where: { projectId, date, appliedAt: null, kind: { not: 'IGNORED' } } });
  }

  private async requireReporter(projectId: string, userId: string) {
    const member = await this.projects.requireMember(projectId, userId);
    if (member.role !== 'MAIN_CONTRACTOR' && member.role !== 'OWNER') {
      throw new ForbiddenException('Chỉ chủ thầu (hoặc chủ nhà) xếp ảnh Zalo');
    }
    return member;
  }
}
