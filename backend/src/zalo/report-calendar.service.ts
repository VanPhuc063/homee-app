import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { NotificationsService } from '../notifications/notifications.service';
import { projectWritable } from '../billing/read-only.middleware';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectsService } from '../projects/projects.service';
import {
  addDays,
  fmtDayMonth,
  isReportDay,
  isValidDate,
  vnDate,
  vnDayRange,
  vnMinutesNow,
} from './report-day.util';
import { ZaloReportService } from './zalo-report.service';

const CLOSE_MINUTES = 21 * 60;
const TZ = { timeZone: 'Asia/Ho_Chi_Minh' } as const;

/** DONE ✓ · MISSED ✕ · OFF nghỉ được duyệt · TODAY hôm nay chưa (trước 21:00) · WEEKEND T7/CN ·
 *  FUTURE chưa tới · NONE trước ngày khởi công. */
export type DayStatus = 'DONE' | 'MISSED' | 'OFF' | 'TODAY' | 'WEEKEND' | 'FUTURE' | 'NONE';

/**
 * R1–R3 — báo cáo bắt buộc thứ 2–thứ 6, chốt 21:00. "Có báo cáo" = ít nhất 1 ảnh báo cáo bước
 * trong ngày (app hoặc Zalo); ảnh chủ nhà gửi không tính cho thầu. Trạng thái tính lại mỗi lần đọc,
 * nên ảnh Zalo tới muộn / thầu xếp ảnh sau 21:00 vẫn xoá được ✕.
 */
@Injectable()
export class ReportCalendarService {
  private logger = new Logger(ReportCalendarService.name);

  constructor(
    private prisma: PrismaService,
    private projects: ProjectsService,
    private notifications: NotificationsService,
    private zaloReport: ZaloReportService,
  ) {}

  /** Số ảnh báo cáo của thầu theo từng ngày VN trong khoảng [from, to]. */
  private async reportCounts(projectId: string, from: string, to: string): Promise<Map<string, number>> {
    const start = vnDayRange(from).start;
    const end = vnDayRange(to).end;
    const [members, senders, evidences, zalo] = await Promise.all([
      this.prisma.projectMember.findMany({ where: { projectId }, select: { userId: true, role: true } }),
      this.prisma.zaloSender.findMany({ where: { projectId }, select: { uid: true, userId: true } }),
      this.prisma.evidence.findMany({
        where: { step: { phase: { projectId } }, createdAt: { gte: start, lt: end } },
        select: { createdAt: true, uploaderId: true, source: true },
      }),
      this.prisma.zaloMessage.findMany({
        where: { projectId, sentAt: { gte: start, lt: end }, kind: { in: ['image', 'video'] }, recalled: false, senderIsSelf: false },
        select: { sentAt: true, senderUid: true },
      }),
    ]);
    const ownerIds = new Set(members.filter((m) => m.role === 'OWNER').map((m) => m.userId));
    const ownerUids = new Set(senders.filter((s) => s.userId && ownerIds.has(s.userId)).map((s) => s.uid));
    const counts = new Map<string, number>();
    const bump = (d: string) => counts.set(d, (counts.get(d) ?? 0) + 1);
    // Ảnh Zalo đã cập nhật vào app (Evidence source ZALO) cũng có trong tin Zalo → chỉ đếm tin Zalo.
    evidences.filter((e) => e.source === 'APP' && !ownerIds.has(e.uploaderId)).forEach((e) => bump(vnDate(e.createdAt)));
    zalo.filter((m) => !ownerUids.has(m.senderUid)).forEach((m) => bump(vnDate(m.sentAt)));
    return counts;
  }

  private startDate(p: { constructionStartDate: Date | null; createdAt: Date }) {
    return vnDate(p.constructionStartDate ?? p.createdAt);
  }

  private statusOf(date: string, today: string, startDate: string, count: number, offStatus: string | null, now: number): DayStatus {
    if (date > today) return 'FUTURE';
    if (date < startDate) return 'NONE';
    if (!isReportDay(date)) return 'WEEKEND';
    if (count > 0) return 'DONE';
    if (offStatus === 'APPROVED') return 'OFF';
    if (date === today && now < CLOSE_MINUTES) return 'TODAY';
    return 'MISSED';
  }

  /** R2 — lịch báo cáo một tháng (YYYY-MM). */
  async month(projectId: string, userId: string, monthParam?: string) {
    await this.projects.requireMember(projectId, userId);
    const today = vnDate();
    const month = monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : today.slice(0, 7);
    return this.computeMonth(projectId, month);
  }

  async computeMonth(projectId: string, month: string) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { name: true, constructionStartDate: true, createdAt: true },
    });
    if (!project) throw new NotFoundException();
    const first = `${month}-01`;
    const last = addDays(addDays(first, 32).slice(0, 7) + '-01', -1);
    const today = vnDate();
    const now = vnMinutesNow();
    const startDate = this.startDate(project);
    const [counts, offs] = await Promise.all([
      this.reportCounts(projectId, first, last),
      this.prisma.reportDay.findMany({ where: { projectId, date: { gte: first, lte: last } } }),
    ]);
    const offByDate = new Map(offs.map((o) => [o.date, o]));
    const days: { date: string; status: DayStatus; photos: number; offStatus: string | null; offReason: string | null }[] = [];
    for (let d = first; d <= last; d = addDays(d, 1)) {
      const off = offByDate.get(d);
      const photos = counts.get(d) ?? 0;
      days.push({
        date: d,
        status: this.statusOf(d, today, startDate, photos, off?.offStatus ?? null, now),
        photos,
        offStatus: off?.offStatus ?? null,
        offReason: off?.offReason ?? null,
      });
    }
    const required = days.filter((d) => ['DONE', 'MISSED', 'OFF'].includes(d.status));
    const done = required.filter((d) => d.status === 'DONE').length;
    const missed = required.filter((d) => d.status === 'MISSED').length;
    const off = required.filter((d) => d.status === 'OFF').length;
    const counted = done + missed;
    return {
      month,
      projectName: project.name,
      today,
      days,
      stats: { required: required.length, done, missed, off, rate: counted ? Math.round((done / counted) * 100) : null },
    };
  }

  /** R1 — "Hôm nay nghỉ": thầu xin, chủ nhà duyệt thì không tính ✕. Chủ nhà tự ghi thì duyệt luôn. */
  async requestOff(projectId: string, userId: string, date: string, reason: string) {
    const member = await this.projects.requireMember(projectId, userId, ['MAIN_CONTRACTOR', 'OWNER']);
    if (!isValidDate(date)) throw new BadRequestException('date phải dạng YYYY-MM-DD');
    const text = String(reason ?? '').trim().slice(0, 300);
    if (!text) throw new BadRequestException('Cần ghi lý do nghỉ');
    const byOwner = member.role === 'OWNER';
    const data = {
      offStatus: byOwner ? 'APPROVED' : 'REQUESTED',
      offReason: text,
      offRequestedById: userId,
      offDecidedById: byOwner ? userId : null,
      offDecidedAt: byOwner ? new Date() : null,
    };
    await this.prisma.reportDay.upsert({
      where: { projectId_date: { projectId, date } },
      create: { projectId, date, ...data },
      update: data,
    });
    if (!byOwner) {
      await this.notifications.notifyProject(projectId, {
        title: 'Thầu xin nghỉ báo cáo',
        body: `Ngày ${fmtDayMonth(date)}: ${text}. Đồng ý thì ngày này không tính ✕.`,
        type: 'REPORT_OFF_REQUESTED',
        data: { projectId, date },
        roles: ['OWNER'],
      });
    }
    return { ok: true, offStatus: data.offStatus };
  }

  async decideOff(projectId: string, userId: string, date: string, approve: boolean) {
    await this.projects.requireMember(projectId, userId, ['OWNER']);
    const row = await this.prisma.reportDay.findUnique({ where: { projectId_date: { projectId, date } } });
    if (!row?.offStatus) throw new NotFoundException('Không có đơn xin nghỉ ngày này');
    if (row.offStatus !== 'REQUESTED') throw new ForbiddenException('Đơn này đã được xử lý');
    await this.prisma.reportDay.update({
      where: { projectId_date: { projectId, date } },
      data: { offStatus: approve ? 'APPROVED' : 'REJECTED', offDecidedById: userId, offDecidedAt: new Date() },
    });
    await this.notifications.notifyProject(projectId, {
      title: approve ? 'Chủ nhà đồng ý ngày nghỉ' : 'Chủ nhà không đồng ý ngày nghỉ',
      body: `Ngày ${fmtDayMonth(date)}${approve ? ' không tính ✕.' : ' vẫn tính là không báo cáo.'}`,
      type: 'REPORT_OFF_DECIDED',
      data: { projectId, date },
      roles: ['MAIN_CONTRACTOR'],
    });
    return { ok: true };
  }

  // ── job tự động ────────────────────────────────────────────────────────────

  /**
   * Dự án đang thi công có thầu chính. Mặc định bỏ dự án hết gói (chỉ đọc): không tạo báo cáo được
   * nữa thì không soạn việc, không nhắc, không đánh ✕ ngày đó.
   */
  private async activeProjects(writableOnly = true) {
    const list = await this.prisma.project.findMany({
      where: { status: 'ACTIVE', members: { some: { role: 'MAIN_CONTRACTOR' } } },
      select: { id: true, name: true, reportChannel: true, zaloProjectId: true, constructionStartDate: true, createdAt: true },
    });
    if (!writableOnly) return list;
    const ok = await Promise.all(list.map((p) => projectWritable(this.prisma, p.id)));
    return list.filter((_, i) => ok[i]);
  }

  /** Hôm nay đã có báo cáo / được duyệt nghỉ chưa. */
  private async todayState(projectId: string, today: string) {
    const [counts, off] = await Promise.all([
      this.reportCounts(projectId, today, today),
      this.prisma.reportDay.findUnique({ where: { projectId_date: { projectId, date: today } } }),
    ]);
    return { reported: (counts.get(today) ?? 0) > 0, off, };
  }

  /** 06:30 T2–T7 — soạn danh sách việc hôm nay cho công trình báo cáo qua Zalo. */
  @Cron('30 6 * * 1-6', TZ)
  async morningPlans() {
    const today = vnDate();
    for (const p of await this.activeProjects()) {
      if (p.reportChannel !== 'ZALO' || !p.zaloProjectId) continue;
      try {
        const plan = await this.zaloReport.ensurePlan(p.id, today);
        await this.notifications.notifyProject(p.id, {
          title: 'Danh sách việc hôm nay',
          body: `${plan.items.length} việc cho "${p.name}". Mở app, sửa nếu cần rồi bấm Copy gửi nhóm Zalo.`,
          type: 'ZALO_DAY_PLAN',
          data: { projectId: p.id, date: today },
          roles: ['MAIN_CONTRACTOR'],
        });
      } catch (e) {
        this.logger.warn(`Soạn danh sách việc ${p.id} lỗi: ${(e as Error).message}`);
      }
    }
  }

  /** 17:00 và 20:30 T2–T6 — nhắc thầu khi hôm nay chưa có ảnh báo cáo. */
  @Cron('0 17 * * 1-5', TZ)
  remindFirst() {
    return this.remind('Nhắc báo cáo hôm nay');
  }

  @Cron('30 20 * * 1-5', TZ)
  remindSecond() {
    return this.remind('Nhắc lần 2: chưa có báo cáo hôm nay');
  }

  private async remind(title: string) {
    const today = vnDate();
    let sent = 0;
    for (const p of await this.activeProjects()) {
      if (today < this.startDate(p)) continue;
      const { reported, off } = await this.todayState(p.id, today);
      if (reported || off?.offStatus === 'APPROVED' || off?.offStatus === 'REQUESTED') continue;
      await this.notifications.notifyProject(p.id, {
        title,
        body: `"${p.name}" chưa có ảnh báo cáo hôm nay. 21:00 vẫn trống sẽ bị đánh ✕ và báo chủ nhà.`,
        type: 'REPORT_REMINDER',
        data: { projectId: p.id, date: today },
        roles: ['MAIN_CONTRACTOR'],
      });
      sent++;
    }
    this.logger.log(`${title}: ${sent} công trình`);
  }

  /** 21:00 T2–T6 — xếp ảnh Zalo, đánh ✕ ngày không báo cáo và báo chủ nhà. */
  @Cron('0 21 * * 1-5', TZ)
  async closeDay() {
    const today = vnDate();
    for (const p of await this.activeProjects()) {
      try {
        if (p.zaloProjectId) {
          await this.zaloReport.rebuild(p.id, today);
          const pending = await this.zaloReport.pendingCount(p.id, today);
          if (pending) {
            await this.notifications.notifyProject(p.id, {
              title: 'Cập nhật từ Zalo',
              body: `${pending} mục ảnh Zalo hôm nay của "${p.name}" chờ bạn xem và bấm Xong.`,
              type: 'ZALO_DAY_PENDING',
              data: { projectId: p.id, date: today },
              roles: ['MAIN_CONTRACTOR'],
            });
          }
        }
        if (today < this.startDate(p)) continue;
        const { reported, off } = await this.todayState(p.id, today);
        if (reported || off?.offStatus === 'APPROVED' || off?.missedNotifiedAt) continue;
        await this.prisma.reportDay.upsert({
          where: { projectId_date: { projectId: p.id, date: today } },
          create: { projectId: p.id, date: today, missedNotifiedAt: new Date() },
          update: { missedNotifiedAt: new Date() },
        });
        await this.notifications.notifyProject(p.id, {
          title: 'Không có báo cáo hôm nay ✕',
          body: `"${p.name}" ngày ${fmtDayMonth(today)} không có ảnh báo cáo${off?.offStatus === 'REQUESTED' ? ' (thầu xin nghỉ, chờ chủ nhà duyệt)' : ''}.`,
          type: 'REPORT_MISSED',
          data: { projectId: p.id, date: today },
          roles: ['OWNER', 'MAIN_CONTRACTOR'],
        });
      } catch (e) {
        this.logger.warn(`Chốt ngày ${p.id} lỗi: ${(e as Error).message}`);
      }
    }
  }

  /** 08:00 ngày 1 — tổng kết tháng trước (R3). */
  @Cron('0 8 1 * *', TZ)
  async monthlySummary() {
    const lastMonth = addDays(`${vnDate().slice(0, 7)}-01`, -1).slice(0, 7);
    for (const p of await this.activeProjects(false)) {
      try {
        const m = await this.computeMonth(p.id, lastMonth);
        if (!m.stats.required) continue;
        await this.notifications.notifyProject(p.id, {
          title: `Tổng kết báo cáo tháng ${Number(lastMonth.slice(5))}`,
          body: `"${p.name}": ${m.stats.done}/${m.stats.required - m.stats.off} ngày có báo cáo${m.stats.rate != null ? ` (${m.stats.rate}%)` : ''}, ${m.stats.missed} ngày không báo cáo.`,
          type: 'REPORT_MONTHLY',
          data: { projectId: p.id, month: lastMonth },
          roles: ['OWNER', 'MAIN_CONTRACTOR'],
        });
      } catch (e) {
        this.logger.warn(`Tổng kết tháng ${p.id} lỗi: ${(e as Error).message}`);
      }
    }
  }
}
