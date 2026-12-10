import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DriveStorageService } from '../google-drive/drive-storage.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { SchedulingService } from '../scheduling/scheduling.service';
import { WorkforcePolicyService } from '../team/workforce-policy.service';
import { ReportCalendarService } from '../zalo/report-calendar.service';
import { addDays, isValidDate, vnDate, weekday } from '../zalo/report-day.util';
import { B, dm, dmy, footer, newPdf, Pdf, R } from './pdf.util';

const TZ = { timeZone: 'Asia/Ho_Chi_Minh' };
const dayDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
const mondayOf = (d: string) => addDays(d, -((weekday(d) + 6) % 7));
const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const GREEN = '#15803D';
const RED = '#DC2626';
const PLAN = '#D1D5DB';

export type GanttStatus = 'DONE' | 'DOING' | 'TODO';
export interface GanttStep {
  id: string;
  code: string;
  phaseName: string;
  name: string;
  status: GanttStatus;
  planStart: string;
  planEnd: string;
  actualStart: string | null;
  actualEnd: string | null;
  late: boolean;
  lateDays: number;
  photoDays: string[];
}

/**
 * Nhóm D — G1 (Gantt kế hoạch vs thực tế), G2/T7 (báo cáo tuần PDF A4 ngang, tự xuất 21:30 thứ
 * Bảy, lưu Drive chủ nhà), PDF tổng kết tháng (R3) và PDF tổng hợp nhân công. Không có đơn giá.
 */
@Injectable()
export class ProgressReportService {
  private readonly logger = new Logger(ProgressReportService.name);

  constructor(
    private prisma: PrismaService,
    private scheduling: SchedulingService,
    private workforce: WorkforcePolicyService,
    private calendar: ReportCalendarService,
    private driveStorage: DriveStorageService,
    private notifications: NotificationsService,
  ) {}

  private async member(projectId: string, userId: string) {
    const m = await this.prisma.projectMember.findUnique({ where: { projectId_userId: { projectId, userId } } });
    if (!m) throw new ForbiddenException('Bạn không thuộc dự án này');
    return m;
  }

  // ---------------------------------------------------------------- G1 · Gantt

  /** Mọi bước của công trình: kế hoạch (baseline đã chốt, chưa chốt thì lịch dự kiến) và thực tế. */
  private async allSteps(projectId: string, userId: string): Promise<GanttStep[]> {
    const [schedule, steps] = await Promise.all([
      this.scheduling.getSchedule(projectId, userId),
      this.prisma.step.findMany({
        where: { phase: { projectId } },
        select: { id: true, order: true, phase: { select: { code: true, name: true, order: true } } },
      }),
    ]);
    const meta = new Map(steps.map((s) => [s.id, s]));
    const today = vnDate();
    return schedule
      .map((r) => {
        const s = meta.get(r.stepId)!;
        const planStart = vnDate(r.baselineStart ?? r.plannedStart);
        const planEnd = vnDate(r.baselineEnd ?? r.plannedEnd);
        const actualStart = r.actualStart ? vnDate(r.actualStart) : null;
        const actualEnd = r.actualEnd ? vnDate(r.actualEnd) : null;
        const status: GanttStatus = actualEnd ? 'DONE' : actualStart ? 'DOING' : 'TODO';
        const endRef = actualEnd ?? today;
        const late = actualEnd ? actualEnd > planEnd : today > planEnd;
        const lateDays = late ? Math.round((dayDate(endRef).getTime() - dayDate(planEnd).getTime()) / 86_400_000) : 0;
        return {
          id: r.stepId,
          code: s.phase.code,
          phaseName: s.phase.name,
          name: r.stepName,
          status,
          planStart,
          planEnd,
          actualStart,
          actualEnd,
          late,
          lateDays,
          photoDays: [] as string[],
          _sort: s.phase.order * 10_000 + s.order,
        };
      })
      .sort((a, b) => a._sort - b._sort)
      .map(({ _sort, ...g }) => g);
  }

  private async photoDays(projectId: string, from: string, to: string) {
    const ev = await this.prisma.evidence.findMany({
      where: { step: { phase: { projectId } }, createdAt: { gte: dayDate(addDays(from, -1)), lt: dayDate(addDays(to, 1)) } },
      select: { stepId: true, createdAt: true, source: true },
    });
    const byStep = new Map<string, Set<string>>();
    let app = 0;
    let zalo = 0;
    for (const e of ev) {
      const d = vnDate(e.createdAt);
      if (d < from || d > to) continue;
      if (!byStep.has(e.stepId)) byStep.set(e.stepId, new Set());
      byStep.get(e.stepId)!.add(d);
      if (e.source === 'ZALO') zalo++;
      else app++;
    }
    return { byStep, app, zalo };
  }

  private async offDays(projectId: string, from: string, to: string) {
    const offs = await this.prisma.reportDay.findMany({
      where: { projectId, date: { gte: from, lte: to }, offStatus: 'APPROVED' },
      select: { date: true },
    });
    const out = new Set(offs.map((o) => o.date));
    for (let d = from; d <= to; d = addDays(d, 1)) if (weekday(d) === 0) out.add(d);
    return [...out].sort();
  }

  async gantt(projectId: string, userId: string, fromParam?: string, toParam?: string) {
    await this.member(projectId, userId);
    const today = vnDate();
    const from = isValidDate(fromParam) ? fromParam : mondayOf(today);
    const to = isValidDate(toParam) ? toParam : addDays(from, 6);
    if (to < from || addDays(from, 62) < to) throw new BadRequestException('Khoảng ngày không hợp lệ');
    const [all, photos, offDays] = await Promise.all([
      this.allSteps(projectId, userId),
      this.photoDays(projectId, from, to),
      this.offDays(projectId, from, to),
    ]);
    const overlaps = (a: string | null, b: string | null) => !!a && !!b && a <= to && b >= from;
    const steps = all
      .filter((s) => overlaps(s.planStart, s.planEnd) || overlaps(s.actualStart, s.actualEnd ?? today))
      .map((s) => ({ ...s, photoDays: [...(photos.byStep.get(s.id) ?? [])].sort() }));
    return {
      from,
      to,
      today,
      offDays,
      steps,
      summary: {
        doing: steps.filter((s) => s.status === 'DOING').length,
        late: steps.filter((s) => s.late && s.status !== 'DONE').length,
        done: steps.filter((s) => s.actualEnd && s.actualEnd >= from && s.actualEnd <= to).length,
        photos: photos.app + photos.zalo,
      },
    };
  }

  // ---------------------------------------------------------------- G2 · báo cáo tuần

  private async weekData(projectId: string, userId: string, weekStart: string) {
    const weekEnd = addDays(weekStart, 6);
    const nextEnd = addDays(weekStart, 13);
    const today = vnDate();
    const project = await this.prisma.project.findUnique({ where: { id: projectId }, select: { name: true, address: true } });
    if (!project) throw new NotFoundException();
    const contractorIds = (
      await this.prisma.projectMember.findMany({
        where: { projectId, role: { in: ['MAIN_CONTRACTOR', 'SUB_CONTRACTOR'] } },
        select: { userId: true },
      })
    ).map((m) => m.userId);
    const [dash, all, photos, offDays, labor, materials, notes] = await Promise.all([
      this.scheduling.getDashboard(projectId, userId),
      this.allSteps(projectId, userId),
      this.photoDays(projectId, weekStart, weekEnd),
      this.offDays(projectId, weekStart, nextEnd),
      this.workforce.days(projectId, weekStart, weekEnd),
      this.prisma.materialLog.findMany({
        where: { projectId, reportDate: { gte: dayDate(weekStart), lte: dayDate(weekEnd) } },
        select: { photos: { select: { kind: true } } },
      }),
      this.prisma.comment.findMany({
        where: {
          authorId: { in: contractorIds },
          step: { phase: { projectId } },
          body: { not: '' },
          createdAt: { gte: dayDate(addDays(weekStart, -1)), lt: dayDate(addDays(weekEnd, 1)) },
        },
        orderBy: { createdAt: 'desc' },
        take: 30,
        include: { author: { select: { name: true } }, step: { select: { name: true, phase: { select: { code: true } } } } },
      }),
    ]);
    const inRange = (a: string | null, b: string | null, f: string, t: string) => !!a && !!b && a <= t && b >= f;
    const ganttSteps = all
      .filter((s) => inRange(s.planStart, s.planEnd, weekStart, nextEnd) || inRange(s.actualStart, s.actualEnd ?? today, weekStart, weekEnd))
      .map((s) => ({ ...s, photoDays: [...(photos.byStep.get(s.id) ?? [])] }));
    return {
      project,
      weekStart,
      weekEnd,
      nextEnd,
      today,
      offDays,
      metrics: {
        plannedPercent: Math.round(dash.plannedPercent ?? 0),
        actualPercent: Math.round(dash.actualPercent ?? 0),
        doneThisWeek: all.filter((s) => s.actualEnd && s.actualEnd >= weekStart && s.actualEnd <= weekEnd).length,
        doneTotal: all.filter((s) => s.status === 'DONE').length,
        total: all.length,
        doing: all.filter((s) => s.status === 'DOING').length,
        late: all.filter((s) => s.late && s.status !== 'DONE').length,
        manDays: labor.reduce((sum, d) => sum + (d.present ?? 0), 0),
        laborDays: labor.filter((d) => d.present != null).length,
        materials: materials.length,
        withClip: materials.filter((m) => m.photos.some((p) => p.kind === 'CLIP')).length,
        withInvoice: materials.filter((m) => m.photos.some((p) => p.kind !== 'CLIP')).length,
        photosApp: photos.app,
        photosZalo: photos.zalo,
      },
      ganttSteps,
      labor,
      nextWeek: all.filter((s) => s.status !== 'DONE' && s.planStart <= nextEnd && s.planEnd > weekEnd),
      notes: notes
        .filter((c) => {
          const d = vnDate(c.createdAt);
          return d >= weekStart && d <= weekEnd;
        })
        .slice(0, 8)
        .map((c) => ({ date: vnDate(c.createdAt), by: c.author.name, step: `${c.step.phase.code} · ${c.step.name}`, body: c.body })),
    };
  }

  async weeklyPdf(projectId: string, userId: string, weekParam?: string): Promise<Buffer> {
    await this.member(projectId, userId);
    const week = mondayOf(isValidDate(weekParam) ? weekParam : vnDate());
    return this.renderWeekly(await this.weekData(projectId, userId, week));
  }

  private renderWeekly(w: Awaited<ReturnType<ProgressReportService['weekData']>>): Promise<Buffer> {
    const { doc, done } = newPdf('landscape');
    const W = doc.page.width - 60;
    const m = w.metrics;

    // Tiêu đề
    B(doc).fontSize(15).fillColor('#111827').text(`Báo cáo tuần · ${w.project.name}`, 30, 28);
    R(doc)
      .fontSize(9)
      .fillColor('#6B7280')
      .text(`Tuần ${dmy(w.weekStart)} – ${dmy(w.weekEnd)}${w.project.address ? ` · ${w.project.address}` : ''} · Bản gửi chủ nhà, không có đơn giá`);

    // 6 chỉ số
    const cards: [string, string, string][] = [
      [`${m.actualPercent}%`, 'Tiến độ thực tế', `Kế hoạch ${m.plannedPercent}%${m.actualPercent < m.plannedPercent ? ` · chậm ${m.plannedPercent - m.actualPercent}%` : ''}`],
      [`${m.doneThisWeek}`, 'Bước xong trong tuần', `Tổng ${m.doneTotal}/${m.total} bước`],
      [`${m.doing}`, 'Bước đang làm', m.late ? `${m.late} bước trễ kế hoạch` : 'Không có bước trễ'],
      [`${m.manDays}`, 'Ngày công thợ', `${m.laborDays} ngày có chấm công`],
      [`${m.materials}`, 'Món vật tư', m.materials ? `${m.withClip} có clip · ${m.withInvoice} có hoá đơn` : 'Không nhập vật tư'],
      [`${m.photosApp + m.photosZalo}`, 'Ảnh báo cáo', `Zalo ${m.photosZalo} · App ${m.photosApp}`],
    ];
    const cw = (W - 5 * 8) / 6;
    const cy = 68;
    cards.forEach(([v, label, sub], i) => {
      const x = 30 + i * (cw + 8);
      doc.roundedRect(x, cy, cw, 54, 6).fillAndStroke('#F9FAFB', '#E5E7EB');
      B(doc).fontSize(16).fillColor(i === 2 && m.late ? RED : GREEN).text(v, x + 8, cy + 7, { width: cw - 16 });
      B(doc).fontSize(8).fillColor('#111827').text(label, x + 8, cy + 28, { width: cw - 16 });
      R(doc).fontSize(7).fillColor('#6B7280').text(sub, x + 8, cy + 40, { width: cw - 16, lineBreak: false, ellipsis: true });
    });

    // Gantt 2 tuần
    let y = cy + 68;
    B(doc).fontSize(11).fillColor('#111827').text('Tiến độ 2 tuần — tuần này (thực tế) và tuần sau (kế hoạch)', 30, y);
    y += 16;
    this.drawGantt(doc, w, 30, y, W);
    y = doc.y + 10;

    // Bảng nhân công + việc tuần sau / ghi chú
    if (y > doc.page.height - 170) {
      doc.addPage();
      y = 30;
    }
    const half = (W - 16) / 2;
    this.drawLabor(doc, w.labor, 30, y, half);
    const leftEnd = doc.y;
    let ry = y;
    B(doc).fontSize(11).fillColor('#111827').text('Việc tuần sau', 30 + half + 16, ry);
    ry += 15;
    R(doc).fontSize(8).fillColor('#374151');
    if (!w.nextWeek.length) doc.text('Chưa có bước nào theo kế hoạch tuần sau.', 30 + half + 16, ry, { width: half });
    for (const s of w.nextWeek.slice(0, 10)) {
      doc.text(`• ${s.code} · ${s.name} (${dm(s.planStart)}–${dm(s.planEnd)})${s.late ? ' — đang trễ' : ''}`, 30 + half + 16, ry, {
        width: half,
      });
      ry = doc.y + 1;
    }
    if (w.nextWeek.length > 10) doc.text(`… và ${w.nextWeek.length - 10} bước khác`, 30 + half + 16, ry, { width: half });
    ry = doc.y + 10;
    B(doc).fontSize(11).fillColor('#111827').text('Ghi chú của thầu', 30 + half + 16, ry);
    ry += 15;
    R(doc).fontSize(8).fillColor('#374151');
    if (!w.notes.length) doc.text('Không có ghi chú trong tuần.', 30 + half + 16, ry, { width: half });
    for (const n of w.notes) {
      doc.text(`${dm(n.date)} · ${n.by} · ${n.step}: ${n.body}`, 30 + half + 16, ry, { width: half });
      ry = doc.y + 2;
    }
    doc.y = Math.max(leftEnd, doc.y);

    footer(doc, `Nhật Ký An Cư · xuất lúc ${new Date().toLocaleString('vi-VN', TZ)} · Ảnh, clip, hoá đơn gốc lưu trong Google Drive của chủ nhà`);
    doc.end();
    return done;
  }

  private drawGantt(doc: Pdf, w: Awaited<ReturnType<ProgressReportService['weekData']>>, x0: number, y0: number, width: number) {
    const labelW = 210;
    const days = Array.from({ length: 14 }, (_, i) => addDays(w.weekStart, i));
    const dw = (width - labelW) / 14;
    const rowH = 13;
    const off = new Set(w.offDays);
    const maxRows = 13;
    // Ưu tiên bước trễ / đang làm khi không đủ chỗ, giữ thứ tự hạng mục.
    const rank = (s: GanttStep) => (s.late && s.status !== 'DONE' ? 0 : s.status === 'DOING' ? 1 : 2);
    const keep = new Set([...w.ganttSteps].sort((a, b) => rank(a) - rank(b)).slice(0, maxRows).map((s) => s.id));
    const rows = w.ganttSteps.filter((s) => keep.has(s.id));

    // Đầu cột
    days.forEach((d, i) => {
      const x = x0 + labelW + i * dw;
      if (off.has(d)) doc.rect(x, y0, dw, 22 + rows.length * rowH).fill('#FDF2F8');
      if (i === 7) doc.moveTo(x, y0).lineTo(x, y0 + 22 + rows.length * rowH).lineWidth(1).stroke('#9CA3AF');
      B(doc).fontSize(7).fillColor(i < 7 ? '#111827' : '#6B7280').text(WD[weekday(d)], x, y0, { width: dw, align: 'center' });
      R(doc).fontSize(6.5).fillColor('#6B7280').text(dm(d), x, y0 + 9, { width: dw, align: 'center' });
    });
    let y = y0 + 22;
    if (!rows.length) {
      R(doc).fontSize(9).fillColor('#6B7280').text('Không có bước nào trong 2 tuần này.', x0, y);
      doc.y = y + 14;
      return;
    }
    const col = (d: string) => Math.max(0, Math.min(14, Math.round((dayDate(d).getTime() - dayDate(w.weekStart).getTime()) / 86_400_000)));
    const lastActual = w.today < w.weekEnd ? w.today : w.weekEnd;
    for (const s of rows) {
      doc.moveTo(x0, y + rowH).lineTo(x0 + width, y + rowH).lineWidth(0.3).stroke('#E5E7EB');
      R(doc)
        .fontSize(7.5)
        .fillColor(s.late && s.status !== 'DONE' ? RED : '#111827')
        .text(`${s.code} · ${s.name}`, x0, y + 3, { width: labelW - 6, height: 9, ellipsis: true });
      // Kế hoạch (nhạt)
      if (s.planStart <= days[13] && s.planEnd >= days[0]) {
        const a = col(s.planStart < days[0] ? days[0] : s.planStart);
        const b = col(s.planEnd > days[13] ? days[13] : s.planEnd) + 1;
        doc.roundedRect(x0 + labelW + a * dw + 1, y + 2, (b - a) * dw - 2, 4, 2).fill(PLAN);
      }
      // Thực tế (đậm) — chỉ tuần này, tới hôm nay
      if (s.actualStart && s.actualStart <= lastActual && (s.actualEnd ?? lastActual) >= days[0]) {
        const endA = s.actualEnd && s.actualEnd < lastActual ? s.actualEnd : lastActual;
        const a = col(s.actualStart < days[0] ? days[0] : s.actualStart);
        const b = col(endA) + 1;
        if (b > a) doc.roundedRect(x0 + labelW + a * dw + 1, y + 7, (b - a) * dw - 2, 4.5, 2).fill(s.late ? RED : GREEN);
      }
      for (const p of s.photoDays) {
        const c = col(p);
        doc.circle(x0 + labelW + c * dw + dw - 5, y + 6.5, 2.2).fill('#2563EB');
      }
      y += rowH;
    }
    // Vạch hôm nay
    if (w.today >= days[0] && w.today <= days[13]) {
      const x = x0 + labelW + col(w.today) * dw + dw / 2;
      doc.moveTo(x, y0 + 18).lineTo(x, y).lineWidth(1).stroke(RED);
    }
    y += 4;
    R(doc).fontSize(7).fillColor('#6B7280');
    const legend = [
      [PLAN, 'Kế hoạch'],
      [GREEN, 'Thực tế'],
      [RED, 'Trễ'],
      ['#2563EB', 'Ngày có ảnh'],
      ['#FBCFE8', 'Ngày nghỉ'],
    ];
    let lx = x0;
    for (const [c, t] of legend) {
      doc.rect(lx, y + 2, 10, 5).fill(c);
      doc.fillColor('#6B7280').text(t, lx + 13, y, { lineBreak: false });
      lx += 13 + doc.widthOfString(t) + 14;
    }
    if (w.ganttSteps.length > maxRows) doc.text(`· còn ${w.ganttSteps.length - maxRows} bước khác xem trong app`, lx, y, { lineBreak: false });
    doc.y = y + 12;
  }

  private drawLabor(doc: Pdf, labor: Awaited<ReturnType<WorkforcePolicyService['days']>>, x0: number, y0: number, width: number) {
    B(doc).fontSize(11).fillColor('#111827').text('Nhân công từng ngày', x0, y0);
    let y = y0 + 16;
    const cols = [
      ['Ngày', 0.22],
      ['Có mặt', 0.18],
      ['Khai báo', 0.18],
      ['Tối thiểu', 0.18],
      ['Tình trạng', 0.24],
    ] as const;
    let x = x0;
    doc.rect(x0, y, width, 14).fill('#F3F4F6');
    for (const [t, f] of cols) {
      B(doc).fontSize(7.5).fillColor('#374151').text(t, x + 4, y + 4, { width: width * f - 8 });
      x += width * f;
    }
    y += 14;
    const label: Record<string, [string, string]> = {
      OK: ['Đủ', GREEN],
      SHORT: ['Thiếu thợ', RED],
      MISSING: ['Không chấm công', RED],
      OFF: ['Nghỉ', '#DB2777'],
      PENDING: ['Chưa chấm', '#B45309'],
      FUTURE: ['—', '#9CA3AF'],
      NO_POLICY: ['Chưa đặt mức', '#9CA3AF'],
    };
    for (const d of labor) {
      const [txt, color] = label[d.status] ?? [d.status, '#374151'];
      const vals = [`${WD[weekday(d.date)]} ${dm(d.date)}`, d.present ?? '—', d.declared ?? '—', d.status === 'NO_POLICY' ? '—' : d.min];
      x = x0;
      R(doc).fontSize(8).fillColor('#111827');
      vals.forEach((v, i) => {
        doc.text(String(v), x + 4, y + 3, { width: width * cols[i][1] - 8 });
        x += width * cols[i][1];
      });
      doc.fillColor(color).text(txt + (d.short > 0 ? ` (−${d.short})` : ''), x + 4, y + 3, { width: width * cols[4][1] - 8 });
      y += 13;
      doc.moveTo(x0, y).lineTo(x0 + width, y).lineWidth(0.3).stroke('#E5E7EB');
    }
    doc.y = y + 4;
  }

  /** "Xuất ngay bản tuần này" hoặc cron 21:30 T7: tạo PDF, lưu Drive chủ nhà, báo chủ nhà + thầu. */
  async exportWeek(projectId: string, userId: string | null, weekParam?: string, auto = false) {
    const project = await this.prisma.project.findUnique({ where: { id: projectId }, select: { name: true, driveAccountId: true } });
    if (!project) throw new NotFoundException();
    let actor = userId;
    if (actor) {
      const me = await this.member(projectId, actor);
      if (!['OWNER', 'MAIN_CONTRACTOR'].includes(me.role)) throw new ForbiddenException('Chỉ chủ nhà hoặc thầu chính xuất báo cáo tuần');
    } else {
      actor = (await this.prisma.projectMember.findFirst({ where: { projectId, role: 'OWNER' } }))?.userId ?? null;
      if (!actor) return null;
    }
    const week = mondayOf(isValidDate(weekParam) ? weekParam : vnDate());
    const pdf = await this.renderWeekly(await this.weekData(projectId, actor, week));
    let fileId: string | null = null;
    let error: string | null = null;
    if (!project.driveAccountId) error = 'Chủ nhà chưa kết nối Google Drive';
    else {
      try {
        const up = await this.driveStorage.uploadToProjectPhase(
          project.driveAccountId,
          project.name,
          'Báo cáo tuần',
          `Bao-cao-tuan-${week}.pdf`,
          'application/pdf',
          pdf,
          `Báo cáo tuần ${dmy(week)} – ${dmy(addDays(week, 6))}`,
        );
        fileId = up.fileId;
      } catch (e) {
        error = (e as Error).message;
      }
    }
    const rec = await this.prisma.weeklyReport.upsert({
      where: { projectId_weekStart: { projectId, weekStart: week } },
      create: { projectId, weekStart: week, fileId, error, auto, createdById: userId },
      update: { fileId: fileId ?? undefined, error, auto, createdById: userId },
    });
    await this.notifications.notifyProject(projectId, {
      title: `Báo cáo tuần ${dm(week)}–${dm(addDays(week, 6))}`,
      body: fileId
        ? `"${project.name}": đã xuất báo cáo tuần và lưu vào Google Drive của chủ nhà.`
        : `"${project.name}": đã tạo báo cáo tuần nhưng chưa lưu được vào Drive (${error}). Mở app để xem.`,
      type: 'WEEKLY_REPORT',
      data: { projectId, week },
      roles: ['OWNER', 'MAIN_CONTRACTOR'],
      excludeUserId: userId ?? undefined,
    });
    return this.toView(rec);
  }

  private toView(r: { weekStart: string; fileId: string | null; error: string | null; auto: boolean; updatedAt: Date }) {
    return {
      weekStart: r.weekStart,
      weekEnd: addDays(r.weekStart, 6),
      status: r.fileId ? ('SENT' as const) : ('NO_DRIVE' as const),
      fileId: r.fileId,
      error: r.error,
      auto: r.auto,
      exportedAt: r.updatedAt,
    };
  }

  /** T7 — danh sách tuần: đã gửi / sắp gửi (21:30 T7) / chưa xuất. */
  async listWeeks(projectId: string, userId: string) {
    const me = await this.member(projectId, userId);
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { constructionStartDate: true, createdAt: true, status: true },
    });
    if (!project) throw new NotFoundException();
    const recs = await this.prisma.weeklyReport.findMany({ where: { projectId } });
    const byWeek = new Map(recs.map((r) => [r.weekStart, r]));
    const today = vnDate();
    const current = mondayOf(today);
    const first = mondayOf(vnDate(project.constructionStartDate ?? project.createdAt));
    const weeks: (ReturnType<ProgressReportService['toView']> | { weekStart: string; weekEnd: string; status: 'UPCOMING' | 'NOT_EXPORTED' })[] =
      [];
    for (let wk = current; wk >= first && weeks.length < 26; wk = addDays(wk, -7)) {
      const r = byWeek.get(wk);
      if (r) weeks.push(this.toView(r));
      else weeks.push({ weekStart: wk, weekEnd: addDays(wk, 6), status: wk === current ? 'UPCOMING' : 'NOT_EXPORTED' });
    }
    return { canExport: ['OWNER', 'MAIN_CONTRACTOR'].includes(me.role), autoAt: 'Thứ Bảy 21:30', weeks };
  }

  /** 21:30 thứ Bảy — tự xuất báo cáo tuần cho mọi công trình đang thi công. */
  @Cron('30 21 * * 6', TZ)
  async weeklyCron() {
    const week = mondayOf(vnDate());
    const projects = await this.prisma.project.findMany({ where: { status: 'ACTIVE' }, select: { id: true } });
    for (const p of projects) {
      try {
        const done = await this.prisma.weeklyReport.findUnique({ where: { projectId_weekStart: { projectId: p.id, weekStart: week } } });
        if (done?.fileId) continue;
        await this.exportWeek(p.id, null, week, true);
      } catch (e) {
        this.logger.warn(`Báo cáo tuần ${p.id} lỗi: ${(e as Error).message}`);
      }
    }
  }

  // ---------------------------------------------------------------- R3 · PDF tổng kết tháng

  async monthlyPdf(projectId: string, userId: string, monthParam?: string): Promise<Buffer> {
    await this.member(projectId, userId);
    const month = monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : vnDate().slice(0, 7);
    const m = await this.calendar.computeMonth(projectId, month);
    const { doc, done } = newPdf('portrait');
    const W = doc.page.width - 60;
    B(doc).fontSize(15).fillColor('#111827').text(`Tổng kết báo cáo tháng ${Number(month.slice(5))}/${month.slice(0, 4)}`, 30, 30);
    R(doc).fontSize(10).fillColor('#6B7280').text(m.projectName);
    const counted = m.stats.done + m.stats.missed;
    const cards: [string, string][] = [
      [String(m.stats.required), 'Ngày phải báo cáo (T2–T6)'],
      [String(m.stats.done), 'Có báo cáo'],
      [String(m.stats.missed), 'Không báo cáo'],
      [m.stats.rate != null ? `${m.stats.rate}%` : '—', `Tỷ lệ (${m.stats.done}/${counted})`],
    ];
    const cw = (W - 3 * 8) / 4;
    cards.forEach(([v, l], i) => {
      const x = 30 + i * (cw + 8);
      doc.roundedRect(x, 75, cw, 48, 6).fillAndStroke('#F9FAFB', '#E5E7EB');
      B(doc).fontSize(16).fillColor(i === 2 && m.stats.missed ? RED : GREEN).text(v, x + 8, 82, { width: cw - 16 });
      R(doc).fontSize(8).fillColor('#374151').text(l, x + 8, 104, { width: cw - 16 });
    });

    // Lịch tháng
    let y = 140;
    const cell = W / 7;
    ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].forEach((d, i) => B(doc).fontSize(8).fillColor('#6B7280').text(d, 30 + i * cell, y, { width: cell, align: 'center' }));
    y += 14;
    const lead = (weekday(m.days[0].date) + 6) % 7;
    const sym: Record<string, [string, string, string]> = {
      DONE: ['', GREEN, '#F0FDF4'],
      MISSED: ['', RED, '#FEF2F2'],
      OFF: ['Nghỉ', '#DB2777', '#FDF2F8'],
      TODAY: ['Hôm nay', '#B45309', '#FFFBEB'],
      WEEKEND: ['', '#9CA3AF', '#F3F4F6'],
    };
    m.days.forEach((d, i) => {
      const k = lead + i;
      const x = 30 + (k % 7) * cell;
      const cy = y + Math.floor(k / 7) * 34;
      const [s, c, bg] = sym[d.status] ?? ['', '#9CA3AF', '#FFFFFF'];
      doc.rect(x + 1, cy, cell - 2, 32).fillAndStroke(bg, '#E5E7EB');
      R(doc).fontSize(7).fillColor('#6B7280').text(String(Number(d.date.slice(8))), x + 4, cy + 3);
      const mx = x + cell / 2;
      // ✓ / ✕ vẽ bằng nét (font Arial không có 2 ký tự này).
      if (d.status === 'DONE') doc.moveTo(mx - 6, cy + 19).lineTo(mx - 1, cy + 24).lineTo(mx + 7, cy + 13).lineWidth(2).stroke(c);
      else if (d.status === 'MISSED') {
        doc.moveTo(mx - 5, cy + 13).lineTo(mx + 5, cy + 24).lineWidth(2).stroke(c);
        doc.moveTo(mx + 5, cy + 13).lineTo(mx - 5, cy + 24).lineWidth(2).stroke(c);
      } else if (s) B(doc).fontSize(9).fillColor(c).text(s, x, cy + 15, { width: cell, align: 'center' });
    });
    y += Math.ceil((lead + m.days.length) / 7) * 34 + 16;

    B(doc).fontSize(11).fillColor('#111827').text('Ngày không báo cáo', 30, y);
    y += 16;
    const missed = m.days.filter((d) => d.status === 'MISSED' || d.status === 'OFF');
    R(doc).fontSize(9).fillColor('#374151');
    if (!missed.length) doc.text('Không có ngày nào bị thiếu báo cáo.', 30, y);
    for (const d of missed) {
      const reason =
        d.status === 'OFF'
          ? `Nghỉ (chủ nhà đồng ý)${d.offReason ? `: ${d.offReason}` : ''}`
          : d.offStatus === 'PENDING'
            ? `Xin nghỉ chưa được duyệt${d.offReason ? `: ${d.offReason}` : ''}`
            : d.offStatus === 'REJECTED'
              ? `Xin nghỉ bị từ chối${d.offReason ? `: ${d.offReason}` : ''}`
              : 'Không có ảnh báo cáo bước, không xin nghỉ';
      doc.fillColor(d.status === 'OFF' ? '#DB2777' : RED).text(`${WD[weekday(d.date)]} ${dmy(d.date)}`, 30, doc.y, { continued: true });
      doc.fillColor('#374151').text(` — ${reason}`);
    }
    footer(doc, `Nhật Ký An Cư · xuất lúc ${new Date().toLocaleString('vi-VN', TZ)} · Có báo cáo = ít nhất 1 ảnh báo cáo bước (app hoặc Zalo)`);
    doc.end();
    return done;
  }

  // ---------------------------------------------------------------- PDF tổng hợp nhân công (tuần)

  async workforcePdf(projectId: string, userId: string, dateParam?: string): Promise<Buffer> {
    const s = await this.workforce.summary(projectId, userId, dateParam);
    const project = await this.prisma.project.findUnique({ where: { id: projectId }, select: { name: true } });
    const { doc, done } = newPdf('portrait');
    const W = doc.page.width - 60;
    const mon = s.week[0].date;
    B(doc).fontSize(15).fillColor('#111827').text('Tổng hợp nhân công', 30, 30);
    R(doc)
      .fontSize(10)
      .fillColor('#6B7280')
      .text(`${project?.name ?? ''} · tuần ${dmy(mon)} – ${dmy(s.week[6].date)} · không có đơn giá`);
    const cards: [string, string][] = [
      [String(s.totals.workDays), 'Ngày làm (đã qua)'],
      [String(s.totals.shortDays), 'Ngày thiếu / không chấm'],
      [String(s.totals.missingManDays), 'Ngày công thiếu'],
      [String(s.week.reduce((a, d) => a + (d.present ?? 0), 0)), 'Tổng ngày công'],
    ];
    const cw = (W - 3 * 8) / 4;
    cards.forEach(([v, l], i) => {
      const x = 30 + i * (cw + 8);
      doc.roundedRect(x, 75, cw, 48, 6).fillAndStroke('#F9FAFB', '#E5E7EB');
      B(doc).fontSize(16).fillColor(i > 0 && i < 3 && Number(v) > 0 ? RED : GREEN).text(v, x + 8, 82, { width: cw - 16 });
      R(doc).fontSize(8).fillColor('#374151').text(l, x + 8, 104, { width: cw - 16 });
    });
    this.drawLabor(doc, s.week, 30, 140, W);
    if (s.absent.length) {
      doc.moveDown(0.8);
      B(doc).fontSize(11).fillColor('#111827').text(`Vắng ngày ${dmy(s.date)}`, 30);
      R(doc).fontSize(9).fillColor('#374151');
      for (const a of s.absent) doc.text(`• ${a.name}${a.workerRole ? ` (${a.workerRole})` : ''}${a.reason ? ` — ${a.reason}` : ''}`, 30);
    }
    footer(doc, `Nhật Ký An Cư · xuất lúc ${new Date().toLocaleString('vi-VN', TZ)} · Số thợ lấy từ ảnh chấm công + GPS của thầu`);
    doc.end();
    return done;
  }
}
