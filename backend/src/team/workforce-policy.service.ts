import { BadRequestException, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { WorkforcePolicy } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { addDays, isValidDate, vnDate, vnMinutesNow, weekday } from '../zalo/report-day.util';

const TZ = { timeZone: 'Asia/Ho_Chi_Minh' } as const;

/** Giai đoạn để đặt mức thợ tối thiểu riêng — theo mã hạng mục chuẩn B-01…B-31. */
export const STAGES = [
  { key: 'THO', label: 'Móng – Phần thô', from: 1, to: 14 },
  { key: 'ME', label: 'M&E – Tô trát', from: 15, to: 19 },
  { key: 'HOAN_THIEN', label: 'Hoàn thiện', from: 20, to: 999 },
] as const;
export type StageKey = (typeof STAGES)[number]['key'];

/** OK đủ thợ · SHORT thiếu · OFF ngày nghỉ · PENDING hôm nay chưa chấm · MISSING ngày đã qua không chấm
 *  · FUTURE · NO_POLICY chủ nhà chưa đặt mức. */
export type LaborDayStatus = 'OK' | 'SHORT' | 'OFF' | 'PENDING' | 'MISSING' | 'FUTURE' | 'NO_POLICY';

export interface PolicyInput {
  minWorkers: number;
  phaseMins?: Partial<Record<StageKey, number | null>>;
  workDays: number[];
  deadline: string;
  notifyShort: boolean;
  notifyLate: boolean;
  dailySummary: boolean;
  pin?: string;
  newPin?: string;
}

const dayDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/**
 * Nhóm A · 1 & 4 — chủ nhà đặt và khoá số thợ tối thiểu (PIN), ngày làm việc, hạn chấm công; app
 * so với chấm công của thầu, báo thiếu thợ / quá hạn và gửi tổng hợp 18:00 (thông báo trong app —
 * bot Zalo không gửi tin được vào nhóm).
 */
@Injectable()
export class WorkforcePolicyService {
  private logger = new Logger(WorkforcePolicyService.name);

  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
  ) {}

  private async requireMember(projectId: string, userId: string) {
    const m = await this.prisma.projectMember.findUnique({ where: { projectId_userId: { projectId, userId } } });
    if (!m) throw new ForbiddenException('Bạn không thuộc dự án này');
    return m;
  }

  /** Giai đoạn hiện tại = hạng mục đầu tiên chưa xong. Công trình không theo mã chuẩn thì null. */
  async currentStage(projectId: string): Promise<(typeof STAGES)[number] | null> {
    const phase = await this.prisma.phase.findFirst({
      where: { projectId, status: { not: 'DONE' } },
      orderBy: { order: 'asc' },
      select: { code: true },
    });
    const n = Number(/^B-(\d+)$/.exec(phase?.code ?? '')?.[1]);
    if (!n) return null;
    return STAGES.find((s) => n >= s.from && n <= s.to) ?? null;
  }

  minFor(policy: WorkforcePolicy | null, stage: StageKey | null | undefined): number {
    if (!policy) return 0;
    const byStage = (policy.phaseMins ?? {}) as Partial<Record<StageKey, number | null>>;
    const v = stage ? byStage[stage] : null;
    return typeof v === 'number' && v > 0 ? v : policy.minWorkers;
  }

  /** Mức tối thiểu đang áp dụng hôm nay (0 = chủ nhà chưa đặt). */
  async currentMin(projectId: string) {
    const [policy, stage] = await Promise.all([
      this.prisma.workforcePolicy.findUnique({ where: { projectId } }),
      this.currentStage(projectId),
    ]);
    return { policy, stage, min: this.minFor(policy, stage?.key) };
  }

  async get(projectId: string, userId: string) {
    const me = await this.requireMember(projectId, userId);
    const { policy, stage, min } = await this.currentMin(projectId);
    return {
      myRole: me.role,
      canEdit: me.role === 'OWNER',
      exists: !!policy,
      locked: !!policy?.lockedAt,
      hasPin: !!policy?.pinHash,
      lockedAt: policy?.lockedAt ?? null,
      minWorkers: policy?.minWorkers ?? 0,
      phaseMins: (policy?.phaseMins ?? {}) as Record<string, number | null>,
      workDays: policy?.workDays ?? [1, 2, 3, 4, 5, 6],
      deadline: policy?.deadline ?? '09:00',
      notifyShort: policy?.notifyShort ?? true,
      notifyLate: policy?.notifyLate ?? true,
      dailySummary: policy?.dailySummary ?? true,
      stages: STAGES.map((s) => ({ key: s.key, label: s.label })),
      currentStage: stage ? { key: stage.key, label: stage.label } : null,
      currentMin: min,
    };
  }

  /** Chỉ chủ nhà. Lần đầu đặt PIN; các lần sau phải nhập đúng PIN mới sửa được. */
  async save(projectId: string, userId: string, dto: PolicyInput) {
    const me = await this.requireMember(projectId, userId);
    if (me.role !== 'OWNER') throw new ForbiddenException('Chỉ chủ nhà đặt số thợ tối thiểu');
    const existing = await this.prisma.workforcePolicy.findUnique({ where: { projectId } });

    if (existing?.pinHash) {
      if (!dto.pin || !(await bcrypt.compare(dto.pin, existing.pinHash))) {
        throw new ForbiddenException('Sai mã PIN');
      }
    } else if (!dto.newPin) {
      throw new BadRequestException('Đặt mã PIN 4–6 số để khoá quy định');
    }
    if (dto.newPin !== undefined && !/^\d{4,6}$/.test(dto.newPin)) {
      throw new BadRequestException('Mã PIN gồm 4–6 chữ số');
    }

    const min = Math.round(Number(dto.minWorkers));
    if (!Number.isFinite(min) || min < 1 || min > 300) throw new BadRequestException('Số thợ tối thiểu từ 1 đến 300');
    const phaseMins: Record<string, number | null> = {};
    for (const s of STAGES) {
      const v = dto.phaseMins?.[s.key];
      if (v === undefined || v === null || (v as unknown) === '') continue;
      const n = Math.round(Number(v));
      if (!Number.isFinite(n) || n < 1 || n > 300) throw new BadRequestException(`Mức "${s.label}" từ 1 đến 300`);
      phaseMins[s.key] = n;
    }
    const workDays = [...new Set((dto.workDays ?? []).map(Number))].filter((d) => d >= 0 && d <= 6).sort();
    if (!workDays.length) throw new BadRequestException('Chọn ít nhất 1 ngày làm việc');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(dto.deadline ?? '')) throw new BadRequestException('Giờ hạn chấm công không hợp lệ');

    const data = {
      minWorkers: min,
      phaseMins,
      workDays,
      deadline: dto.deadline,
      notifyShort: !!dto.notifyShort,
      notifyLate: !!dto.notifyLate,
      dailySummary: !!dto.dailySummary,
      lockedAt: new Date(),
      updatedById: userId,
      ...(dto.newPin ? { pinHash: await bcrypt.hash(dto.newPin, 10) } : {}),
    };
    await this.prisma.workforcePolicy.upsert({ where: { projectId }, create: { projectId, ...data }, update: data });

    const { min: current } = await this.currentMin(projectId);
    await this.notifications.notifyProject(projectId, {
      title: 'Chủ nhà đã khoá số thợ tối thiểu',
      body: `Tối thiểu ${current} thợ/ngày, hạn chấm công ${dto.deadline}. Thầu chỉ xem, không sửa được.`,
      type: 'WORKFORCE_POLICY',
      data: { projectId },
      roles: ['MAIN_CONTRACTOR', 'SUB_CONTRACTOR'],
      excludeUserId: userId,
    });
    return this.get(projectId, userId);
  }

  async verifyPin(projectId: string, userId: string, pin: string) {
    const me = await this.requireMember(projectId, userId);
    if (me.role !== 'OWNER') throw new ForbiddenException('Chỉ chủ nhà mở khoá được');
    const p = await this.prisma.workforcePolicy.findUnique({ where: { projectId } });
    if (!p?.pinHash) return { ok: true };
    if (!pin || !(await bcrypt.compare(pin, p.pinHash))) throw new ForbiddenException('Sai mã PIN');
    return { ok: true };
  }

  // ───────────── Trạng thái theo ngày ─────────────

  /** Trạng thái nhân công các ngày trong [from, to] (YYYY-MM-DD giờ VN). */
  async days(projectId: string, from: string, to: string) {
    const [{ policy, stage }, reports, offs] = await Promise.all([
      this.currentMin(projectId),
      this.prisma.workforceReport.findMany({
        where: { projectId, date: { gte: dayDate(from), lte: dayDate(to) } },
        include: { _count: { select: { photos: true } } },
      }),
      this.prisma.reportDay.findMany({ where: { projectId, date: { gte: from, lte: to } } }),
    ]);
    const byDate = new Map(reports.map((r) => [r.date.toISOString().slice(0, 10), r]));
    const offByDate = new Map(offs.map((o) => [o.date, o]));
    const today = vnDate();
    const currentMin = this.minFor(policy, stage?.key);
    // Ngày trước khi chủ nhà đặt quy định thì không tính thiếu / không chấm.
    const since = policy ? vnDate(policy.createdAt) : null;
    const out: {
      date: string;
      status: LaborDayStatus;
      present: number | null;
      declared: number | null;
      min: number;
      short: number;
      sentAt: Date | null;
      photos: number;
    }[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const r = byDate.get(d);
      const min = r?.minRequired ?? currentMin;
      const workDay = policy ? policy.workDays.includes(weekday(d)) : weekday(d) !== 0;
      const off = !workDay || offByDate.get(d)?.offStatus === 'APPROVED';
      let status: LaborDayStatus;
      if (!policy || d < since!) status = r ? 'OK' : d > today ? 'FUTURE' : 'NO_POLICY';
      else if (off) status = 'OFF';
      else if (r) status = r.presentCount >= min ? 'OK' : 'SHORT';
      else if (d > today) status = 'FUTURE';
      else if (d === today) status = 'PENDING';
      else status = 'MISSING';
      out.push({
        date: d,
        status,
        present: r?.presentCount ?? null,
        declared: r?.totalCount ?? null,
        min,
        short: status === 'SHORT' ? min - (r?.presentCount ?? 0) : status === 'MISSING' ? min : 0,
        sentAt: r?.sentAt ?? null,
        photos: r?._count.photos ?? 0,
      });
    }
    return out;
  }

  async daysFor(projectId: string, userId: string, from?: string, to?: string) {
    await this.requireMember(projectId, userId);
    const today = vnDate();
    const f = isValidDate(from) ? from : addDays(today, -6);
    const t = isValidDate(to) ? to : today;
    if (t < f || addDays(f, 62) < t) throw new BadRequestException('Khoảng ngày không hợp lệ');
    return this.days(projectId, f, t);
  }

  /** Nhóm A · 4 — tổng hợp nhân công 1 ngày + bảng tuần (T2–CN). Không có đơn giá. */
  async summary(projectId: string, userId: string, dateParam?: string) {
    const me = await this.requireMember(projectId, userId);
    const date = isValidDate(dateParam) ? dateParam : vnDate();
    const monday = addDays(date, -((weekday(date) + 6) % 7));
    const week = await this.days(projectId, monday, addDays(monday, 6));
    const day = week.find((d) => d.date === date)!;

    const [declared, absences, flags, policy] = await Promise.all([
      this.prisma.teamWorker.count({ where: { active: true, leader: { projectId } } }),
      this.prisma.teamAttendance.findMany({
        where: { date: dayDate(date), present: false, teamWorker: { leader: { projectId } } },
        include: { teamWorker: { select: { name: true, workerRole: true } } },
      }),
      this.prisma.reportDay.findUnique({ where: { projectId_date: { projectId, date } } }),
      this.prisma.workforcePolicy.findUnique({ where: { projectId } }),
    ]);

    const counted = week.filter((d) => d.date <= vnDate() && ['OK', 'SHORT', 'MISSING'].includes(d.status));
    return {
      myRole: me.role,
      date,
      hasPolicy: !!policy,
      deadline: policy?.deadline ?? '09:00',
      today: {
        ...day,
        declared: day.declared ?? declared,
        shortNotifiedAt: flags?.laborShortNotifiedAt ?? null,
        lateNotifiedAt: flags?.laborLateNotifiedAt ?? null,
      },
      absent: absences.map((a) => ({ name: a.teamWorker.name, workerRole: a.teamWorker.workerRole, reason: a.absenceReason })),
      week,
      totals: {
        workDays: counted.length,
        shortDays: counted.filter((d) => d.status !== 'OK').length,
        missingManDays: counted.reduce((s, d) => s + d.short, 0),
      },
    };
  }

  /** Gọi sau khi thầu xác nhận chấm công: thiếu thợ thì báo chủ nhà ngay (1 lần/ngày). */
  async afterCheckIn(projectId: string, projectName: string, date: string, present: number, min: number) {
    const policy = await this.prisma.workforcePolicy.findUnique({ where: { projectId } });
    if (!policy?.notifyShort || !min || present >= min) return;
    const flags = await this.prisma.reportDay.findUnique({ where: { projectId_date: { projectId, date } } });
    if (flags?.laborShortNotifiedAt) return;
    await this.prisma.reportDay.upsert({
      where: { projectId_date: { projectId, date } },
      create: { projectId, date, laborShortNotifiedAt: new Date() },
      update: { laborShortNotifiedAt: new Date() },
    });
    await this.notifications.notifyProject(projectId, {
      title: `Thiếu ${min - present} thợ hôm nay`,
      body: `${projectName}: có mặt ${present}/${min} thợ tối thiểu.`,
      type: 'WORKFORCE_SHORT',
      data: { projectId, date },
      roles: ['OWNER'],
    });
  }

  // ───────────── Lịch tự động ─────────────

  private policyProjects() {
    return this.prisma.workforcePolicy.findMany({
      where: { project: { status: 'ACTIVE', members: { some: { role: 'MAIN_CONTRACTOR' } } } },
      include: { project: { select: { id: true, name: true } } },
    });
  }

  private async isOff(projectId: string, policy: WorkforcePolicy, date: string) {
    if (!policy.workDays.includes(weekday(date))) return true;
    const rd = await this.prisma.reportDay.findUnique({ where: { projectId_date: { projectId, date } } });
    return rd?.offStatus === 'APPROVED';
  }

  /** Mỗi 15 phút buổi sáng: quá hạn chấm công mà chưa chấm → báo chủ nhà + nhắc thầu (1 lần/ngày). */
  @Cron('*/15 5-13 * * *', TZ)
  async lateCheck() {
    const today = vnDate();
    const now = vnMinutesNow();
    for (const p of await this.policyProjects()) {
      if (!p.notifyLate || now < toMinutes(p.deadline) || (await this.isOff(p.projectId, p, today))) continue;
      const [report, flags] = await Promise.all([
        this.prisma.workforceReport.findUnique({ where: { projectId_date: { projectId: p.projectId, date: dayDate(today) } } }),
        this.prisma.reportDay.findUnique({ where: { projectId_date: { projectId: p.projectId, date: today } } }),
      ]);
      if (report || flags?.laborLateNotifiedAt) continue;
      await this.prisma.reportDay.upsert({
        where: { projectId_date: { projectId: p.projectId, date: today } },
        create: { projectId: p.projectId, date: today, laborLateNotifiedAt: new Date() },
        update: { laborLateNotifiedAt: new Date() },
      });
      await this.notifications.notifyProject(p.projectId, {
        title: `Quá ${p.deadline} chưa chấm công`,
        body: `${p.project.name}: thầu chưa xác nhận chấm công hôm nay.`,
        type: 'WORKFORCE_LATE',
        data: { projectId: p.projectId, date: today },
        roles: ['OWNER', 'MAIN_CONTRACTOR'],
      });
    }
  }

  /** 18:00 — tổng hợp nhân công gửi chủ nhà. */
  @Cron('0 18 * * *', TZ)
  async dailySummary() {
    const today = vnDate();
    let sent = 0;
    for (const p of await this.policyProjects()) {
      if (!p.dailySummary || (await this.isOff(p.projectId, p, today))) continue;
      const [day] = await this.days(p.projectId, today, today);
      const body =
        day.present === null
          ? `${p.project.name}: hôm nay thầu không chấm công.`
          : `${p.project.name}: có mặt ${day.present}/${day.min} tối thiểu${day.short ? ` — thiếu ${day.short} thợ` : ' — đủ thợ'}, ${day.photos} ảnh.`;
      await this.notifications.notifyProject(p.projectId, {
        title: 'Tổng hợp nhân công hôm nay',
        body,
        type: 'WORKFORCE_SUMMARY',
        data: { projectId: p.projectId, date: today },
        roles: ['OWNER'],
      });
      sent++;
    }
    this.logger.log(`Tổng hợp nhân công 18:00: ${sent} công trình`);
  }
}
