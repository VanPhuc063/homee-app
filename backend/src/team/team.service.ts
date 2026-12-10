import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EvidenceType } from '@prisma/client';
import { DriveStorageService } from '../google-drive/drive-storage.service';
import { NotificationsService } from '../notifications/notifications.service';
import { createHash } from 'crypto';
import { encryptToken } from '../google-drive/crypto.util';
import { PrismaService } from '../prisma/prisma.service';
import { isValidDate, vnDate } from '../zalo/report-day.util';
import { WorkforcePolicyService } from './workforce-policy.service';

/** Ngày VN dạng Date 00:00 UTC — khớp TeamAttendance.date / WorkforceReport.date. Trước đây dùng
 * ngày UTC nên chấm công trước 07:00 sáng bị ghi sang ngày hôm trước. */
function vnToday(): Date {
  return new Date(`${vnDate()}T00:00:00.000Z`);
}

export const WORKER_ROLES = ['LEADER', 'MAIN', 'HELPER'] as const;
export const WORKER_ROLE_LABEL: Record<string, string> = { LEADER: 'Đội trưởng', MAIN: 'Thợ chính', HELPER: 'Thợ phụ' };

export interface DeclareWorkerInput {
  name: string;
  idNumber: string;
  workerRole: string;
  trades: string[];
  consent: boolean;
}

export interface PhotoMeta {
  lat?: number | null;
  lng?: number | null;
  accuracy?: number | null;
  takenAt?: string | null;
}

const TEAM_TYPE_LABEL: Record<string, string> = {
  PHAN_THO: 'Phần thô',
  SON: 'Sơn',
  THACH_CAO: 'Thạch cao',
  DA: 'Đá',
  KINH_CAU_THANG: 'Kính cầu thang',
  CUA_NHOM: 'Cửa nhôm',
  KHAC: 'Khác',
};
const teamLabel = (m: { role: string; teamType: string | null }) =>
  m.role === 'MAIN_CONTRACTOR' ? 'Thầu chính' : TEAM_TYPE_LABEL[m.teamType as string] ?? 'Khác';

/**
 * Quản lý đội thợ theo Requirements v2.1 §4.5.3-4.5.4 — "đội trưởng" là 1 ProjectMember role
 * SUB_CONTRACTOR có gắn `teamType` (mời qua ProjectsService.addMember/InvitesService.respond như
 * thầu phụ thường, chỉ khác là có teamType). Điểm danh/báo cáo đội tách khỏi AttendanceCheckIn
 * (vốn là chấm công cấp-dự án của SchedulingService) vì đây là chấm công CẤP-ĐỘI, theo từng thợ.
 */
@Injectable()
export class TeamService {
  constructor(
    private prisma: PrismaService,
    private driveStorage: DriveStorageService,
    private notifications: NotificationsService,
    private policy: WorkforcePolicyService,
  ) {}

  private async requireMember(projectId: string, userId: string) {
    const member = await this.prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId, userId } },
    });
    if (!member) throw new ForbiddenException('Bạn không thuộc dự án này');
    return member;
  }

  /** Chỉ member đang gọi mới thao tác được với ĐỘI CỦA CHÍNH MÌNH — không cho đội trưởng này sửa
   * roster/điểm danh của đội trưởng khác. */
  private async requireOwnTeam(projectId: string, userId: string) {
    const member = await this.requireMember(projectId, userId);
    // Thầu chính cũng có "đội" của mình (thợ do chính thầu khai báo — Nhóm A · 2).
    if (member.role === 'MAIN_CONTRACTOR') return member;
    if (member.role !== 'SUB_CONTRACTOR' || !member.teamType) {
      throw new ForbiddenException('Bạn không phải đội trưởng của đội nào trong dự án này');
    }
    return member;
  }

  /** Tổng quan điểm danh — OWNER/MAIN_CONTRACTOR/SUPERVISOR xem được toàn bộ đội trong dự án. */
  async overview(projectId: string, userId: string) {
    const actor = await this.requireMember(projectId, userId);
    if (!['OWNER', 'MAIN_CONTRACTOR', 'SUPERVISOR'].includes(actor.role)) {
      throw new ForbiddenException('Bạn không có quyền xem tổng quan điểm danh');
    }

    const leaders = await this.prisma.projectMember.findMany({
      where: { projectId, role: 'SUB_CONTRACTOR', teamType: { not: null } },
      include: {
        user: { select: { id: true, name: true, phone: true } },
        teamWorkers: { where: { active: true } },
      },
    });

    const today = vnToday();
    const result = [];
    for (const leader of leaders) {
      const workerIds = leader.teamWorkers.map((w) => w.id);
      const attendanceToday = workerIds.length
        ? await this.prisma.teamAttendance.findMany({
            where: { teamWorkerId: { in: workerIds }, date: today },
          })
        : [];
      const reportToday = await this.prisma.teamDailyReport.findUnique({
        where: { projectMemberId_date: { projectMemberId: leader.id, date: today } },
      });
      const workerById = new Map(leader.teamWorkers.map((w) => [w.id, w]));
      const absentWorkers = attendanceToday
        .filter((a) => !a.present)
        .map((a) => ({
          name: workerById.get(a.teamWorkerId)?.name ?? '',
          reason: a.absenceReason,
        }));
      result.push({
        memberId: leader.id,
        teamType: leader.teamType,
        teamTypeLabel: TEAM_TYPE_LABEL[leader.teamType as string],
        leader: leader.user,
        workerCount: leader.teamWorkers.length,
        presentToday: attendanceToday.filter((a) => a.present).length,
        absentToday: attendanceToday.filter((a) => !a.present).length,
        absentWorkers,
        checkedInToday: attendanceToday.length > 0,
        reportSubmittedToday: !!reportToday,
      });
    }
    return result;
  }

  /** Màn của chính đội trưởng — roster + điểm danh hôm nay + báo cáo hôm nay (nếu đã gửi). */
  async myTeam(projectId: string, userId: string) {
    const member = await this.requireOwnTeam(projectId, userId);
    const today = vnToday();
    const workers = await this.prisma.teamWorker.findMany({
      where: { projectMemberId: member.id, active: true },
      include: { attendance: { where: { date: today } } },
      orderBy: { createdAt: 'asc' },
    });
    const report = await this.prisma.teamDailyReport.findUnique({
      where: { projectMemberId_date: { projectMemberId: member.id, date: today } },
      include: { media: true },
    });
    return {
      teamType: member.teamType,
      teamTypeLabel: teamLabel(member),
      workers: workers.map((w) => ({
        id: w.id,
        name: w.name,
        present: w.attendance[0]?.present ?? null,
        absenceReason: w.attendance[0]?.absenceReason ?? null,
      })),
      report,
    };
  }

  async addWorker(projectId: string, userId: string, name: string) {
    const member = await this.requireOwnTeam(projectId, userId);
    if (!name?.trim()) throw new BadRequestException('Cần nhập tên thợ');
    return this.prisma.teamWorker.create({
      data: { projectMemberId: member.id, name: name.trim() },
    });
  }

  /** Nhóm A · 2 — khai báo thợ 1 lần: họ tên, CCCD 12 số (mã hoá, chặn trùng trong công trình),
   * vai trò, hạng mục, ảnh CCCD (tuỳ chọn, lưu Drive chủ nhà, không chia sẻ link). */
  async declareWorker(
    projectId: string,
    userId: string,
    dto: DeclareWorkerInput,
    idPhoto?: { originalname: string; mimetype: string; buffer: Buffer },
  ) {
    const member = await this.requireOwnTeam(projectId, userId);
    const name = dto.name?.trim();
    if (!name) throw new BadRequestException('Cần nhập họ tên thợ');
    const idNumber = (dto.idNumber ?? '').replace(/\s/g, '');
    if (!/^0\d{11}$/.test(idNumber)) throw new BadRequestException('Số CCCD phải đủ 12 chữ số, bắt đầu bằng 0');
    if (!WORKER_ROLES.includes(dto.workerRole as (typeof WORKER_ROLES)[number])) throw new BadRequestException('Chọn vai trò của thợ');
    const trades = [...new Set((dto.trades ?? []).map((t) => String(t).trim()).filter(Boolean))].slice(0, 12);
    if (!trades.length) throw new BadRequestException('Chọn ít nhất 1 hạng mục thợ làm');
    if (!dto.consent) throw new BadRequestException('Cần xác nhận thợ đồng ý cung cấp CCCD');

    const idHash = createHash('sha256').update(`${projectId}:${idNumber}`).digest('hex');
    const dup = await this.prisma.teamWorker.findFirst({
      where: { idHash, active: true, leader: { projectId } },
      select: { name: true },
    });
    if (dup) throw new ConflictException(`CCCD này đã khai báo cho thợ "${dup.name}" trong công trình`);

    let idPhotoKey: string | undefined;
    if (idPhoto) {
      const project = await this.prisma.project.findUnique({ where: { id: projectId } });
      if (project?.driveAccountId) {
        const up = await this.driveStorage.uploadToProjectPhase(
          project.driveAccountId,
          project.name,
          'Nhân công',
          `cccd-${idNumber.slice(-4)}-${Date.now()}.jpg`,
          idPhoto.mimetype,
          idPhoto.buffer,
        );
        idPhotoKey = up.fileId;
      }
    }

    const w = await this.prisma.teamWorker.create({
      data: {
        projectMemberId: member.id,
        name,
        idNumberEnc: encryptToken(idNumber),
        idLast4: idNumber.slice(-4),
        idHash,
        workerRole: dto.workerRole,
        trades,
        idPhotoKey,
        consentAt: new Date(),
      },
    });
    return { id: w.id, name: w.name, idLast4: w.idLast4, workerRole: w.workerRole, trades: w.trades, hasIdPhoto: !!idPhotoKey };
  }

  async removeWorker(workerId: string, userId: string) {
    const worker = await this.prisma.teamWorker.findUnique({
      where: { id: workerId },
      include: { leader: true },
    });
    if (!worker) throw new NotFoundException();
    if (worker.leader.userId !== userId) {
      throw new ForbiddenException('Chỉ đội trưởng của đội này mới xoá được thợ');
    }
    return this.prisma.teamWorker.update({ where: { id: workerId }, data: { active: false } });
  }

  /** Điểm danh cả đội cho hôm nay — gửi lại trong ngày thì ghi đè (giống AttendanceCheckIn). */
  async submitAttendance(
    projectId: string,
    userId: string,
    entries: { teamWorkerId: string; present: boolean; absenceReason?: string }[],
  ) {
    // Đội trưởng điểm danh đội mình; thầu chính điểm danh được mọi đội trong dự án (màn 20–21).
    const actor = await this.requireMember(projectId, userId);
    const isMain = actor.role === 'MAIN_CONTRACTOR';
    if (!isMain) await this.requireOwnTeam(projectId, userId);
    if (!entries?.length) throw new BadRequestException('Chưa điểm danh thợ nào');

    const workers = await this.prisma.teamWorker.findMany({
      where: {
        id: { in: entries.map((e) => e.teamWorkerId) },
        ...(isMain ? { leader: { projectId } } : { projectMemberId: actor.id }),
      },
      select: { id: true },
    });
    const validIds = new Set(workers.map((w) => w.id));
    const today = vnToday();

    await this.prisma.$transaction(
      entries
        .filter((e) => validIds.has(e.teamWorkerId))
        .map((e) =>
          this.prisma.teamAttendance.upsert({
            where: { teamWorkerId_date: { teamWorkerId: e.teamWorkerId, date: today } },
            create: {
              teamWorkerId: e.teamWorkerId,
              date: today,
              present: e.present,
              absenceReason: e.present ? undefined : e.absenceReason,
            },
            update: {
              present: e.present,
              absenceReason: e.present ? null : e.absenceReason,
            },
          }),
        ),
    );
    return { ok: true };
  }

  /** Báo cáo công việc hàng ngày — 0-1 ảnh/video đính kèm (giống AttendanceCheckIn: đơn giản, 1
   * file/lượt). Gửi lại trong ngày thì ghi đè nội dung text, KHÔNG xoá media cũ (cộng dồn). */
  async submitReport(
    projectId: string,
    userId: string,
    dto: { workDone: string; planTomorrow?: string; issues?: string },
    files: { originalname: string; mimetype: string; buffer: Buffer }[],
  ) {
    const member = await this.requireOwnTeam(projectId, userId);
    if (!dto.workDone?.trim()) {
      throw new BadRequestException('Cần ghi công việc đã làm trong ngày');
    }
    const project = await this.prisma.project.findUnique({ where: { id: projectId } });
    if (!project) throw new NotFoundException();

    const today = vnToday();
    const report = await this.prisma.teamDailyReport.upsert({
      where: { projectMemberId_date: { projectMemberId: member.id, date: today } },
      create: {
        projectMemberId: member.id,
        date: today,
        workDone: dto.workDone.trim(),
        planTomorrow: dto.planTomorrow?.trim(),
        issues: dto.issues?.trim(),
      },
      update: {
        workDone: dto.workDone.trim(),
        planTomorrow: dto.planTomorrow?.trim(),
        issues: dto.issues?.trim(),
      },
    });

    if (files?.length) {
      if (!project.driveAccountId) {
        throw new BadRequestException(
          'Công trình chưa liên kết tài khoản Google Drive, chủ nhà cần chọn tài khoản lưu trữ trước',
        );
      }
      const teamLabel = TEAM_TYPE_LABEL[member.teamType as string] ?? 'Đội thợ';
      for (const file of files) {
        const uploaded = await this.driveStorage.uploadToProjectPhase(
          project.driveAccountId,
          project.name,
          `Báo cáo đội — ${teamLabel}`,
          file.originalname || `report-${Date.now()}.jpg`,
          file.mimetype,
          file.buffer,
        );
        await this.prisma.teamReportMedia.create({
          data: {
            reportId: report.id,
            objectKey: uploaded.fileId,
            type: file.mimetype.startsWith('video') ? EvidenceType.VIDEO : EvidenceType.PHOTO,
          },
        });
      }
    }

    const mainContractor = await this.prisma.projectMember.findFirst({
      where: { projectId, role: 'MAIN_CONTRACTOR' },
    });
    if (mainContractor) {
      await this.notifications.notifyUser(mainContractor.userId, {
        title: 'Đội trưởng gửi báo cáo',
        body: `${TEAM_TYPE_LABEL[member.teamType as string]}: ${dto.workDone.trim().slice(0, 120)}`,
        type: 'TEAM_REPORT_SUBMITTED',
        data: { projectId },
      });
    }

    return this.prisma.teamDailyReport.findUnique({
      where: { id: report.id },
      include: { media: true },
    });
  }

  /**
   * Nhân công theo ngày cho tab Thành viên (mockup 20): mọi đội của dự án, từng thợ có mặt/vắng
   * theo ngày được chọn, cộng báo cáo nhân công đã gửi chủ đầu tư hôm đó (nếu có).
   */
  async workforce(projectId: string, userId: string, dateIso?: string) {
    const actor = await this.requireMember(projectId, userId);
    const dateStr = isValidDate(dateIso) ? dateIso : vnDate();
    const date = new Date(`${dateStr}T00:00:00.000Z`);
    const leaders = await this.prisma.projectMember.findMany({
      where: {
        projectId,
        OR: [
          { role: 'SUB_CONTRACTOR', teamType: { not: null } },
          { role: 'MAIN_CONTRACTOR', teamWorkers: { some: { active: true } } },
          ...(actor.role === 'MAIN_CONTRACTOR' ? [{ id: actor.id }] : []),
        ],
      },
      include: {
        user: { select: { id: true, name: true } },
        teamWorkers: { where: { active: true }, include: { attendance: { where: { date } } }, orderBy: { createdAt: 'asc' } },
      },
      orderBy: { createdAt: 'asc' },
    });
    const teams = leaders.map((l) => ({
      memberId: l.id,
      teamType: l.teamType,
      teamTypeLabel: teamLabel(l),
      isMain: l.role === 'MAIN_CONTRACTOR',
      leader: l.user,
      isMine: l.userId === userId || actor.role === 'MAIN_CONTRACTOR',
      workers: l.teamWorkers.map((w) => ({
        id: w.id,
        name: w.name,
        workerRole: w.workerRole,
        trades: w.trades,
        idLast4: w.idLast4,
        present: w.attendance[0]?.present ?? null,
        absenceReason: w.attendance[0]?.absenceReason ?? null,
      })),
    }));
    const all = teams.flatMap((t) => t.workers);
    const report = await this.prisma.workforceReport.findUnique({
      where: { projectId_date: { projectId, date } },
      include: { photos: { orderBy: { createdAt: 'asc' } } },
    });
    const [day] = await this.policy.days(projectId, dateStr, dateStr);
    const pol = await this.prisma.workforcePolicy.findUnique({ where: { projectId } });
    return {
      date,
      myRole: actor.role,
      myMemberId: actor.id,
      labor: {
        status: day.status,
        min: day.min,
        hasPolicy: !!pol,
        deadline: pol?.deadline ?? '09:00',
      },
      present: all.filter((w) => w.present === true).length,
      absent: all.filter((w) => w.present === false).length,
      total: all.length,
      teams,
      report: report && {
        sentAt: report.sentAt,
        presentCount: report.presentCount,
        totalCount: report.totalCount,
        photos: report.photos.map((p) => ({
          id: p.id,
          objectKey: p.objectKey,
          createdAt: p.createdAt,
          takenAt: p.takenAt,
          hasGps: p.lat !== null && p.lng !== null,
        })),
      },
    };
  }

  /**
   * Gửi báo cáo nhân công hôm nay cho chủ đầu tư (mockup 21) — bắt buộc ≥1 ảnh tại công trình.
   * Thầu chính hoặc đội trưởng gửi; tự động báo Telegram + push cho chủ nhà.
   */
  async sendWorkforceReport(
    projectId: string,
    userId: string,
    files: { originalname: string; mimetype: string; buffer: Buffer }[],
    meta: PhotoMeta[] = [],
  ) {
    const member = await this.requireMember(projectId, userId);
    if (member.role !== 'MAIN_CONTRACTOR' && member.role !== 'SUB_CONTRACTOR') {
      throw new ForbiddenException('Chỉ nhà thầu/đội trưởng gửi báo cáo nhân công');
    }
    if (!files?.length) throw new BadRequestException('Bắt buộc ít nhất 1 ảnh tại công trình');
    const project = await this.prisma.project.findUnique({ where: { id: projectId } });
    if (!project) throw new NotFoundException();
    if (!project.driveAccountId) {
      throw new BadRequestException('Công trình chưa liên kết tài khoản Google Drive, chủ nhà cần chọn tài khoản lưu trữ trước');
    }

    // Upload trước, ghi DB sau — Drive lỗi thì không để lại báo cáo không có ảnh.
    const keys: string[] = [];
    for (const file of files) {
      const uploaded = await this.driveStorage.uploadToProjectPhase(
        project.driveAccountId,
        project.name,
        'Nhân công',
        file.originalname || `nhan-cong-${Date.now()}.jpg`,
        file.mimetype,
        file.buffer,
      );
      keys.push(uploaded.fileId);
    }

    const date = vnToday();
    const counts = await this.workforce(projectId, userId);
    const { min } = await this.policy.currentMin(projectId);
    const report = await this.prisma.workforceReport.upsert({
      where: { projectId_date: { projectId, date } },
      create: { projectId, date, sentById: userId, presentCount: counts.present, totalCount: counts.total, minRequired: min || null },
      update: { sentById: userId, sentAt: new Date(), presentCount: counts.present, totalCount: counts.total, minRequired: min || null },
    });
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    await this.prisma.workforceReportPhoto.createMany({
      data: keys.map((objectKey, i) => {
        const m = meta[i] ?? {};
        const takenAt = m.takenAt ? new Date(m.takenAt) : null;
        return {
          reportId: report.id,
          objectKey,
          lat: num(m.lat),
          lng: num(m.lng),
          accuracy: num(m.accuracy),
          takenAt: takenAt && !isNaN(takenAt.getTime()) ? takenAt : null,
        };
      }),
    });

    const owner = await this.prisma.projectMember.findFirst({ where: { projectId, role: 'OWNER' } });
    if (owner) {
      await this.notifications.notifyUser(owner.userId, {
        title: 'Thầu đã chấm công hôm nay',
        body: `${project.name}: ${counts.present}/${counts.total} người có mặt${min ? ` (tối thiểu ${min})` : ''}, kèm ${keys.length} ảnh tại công trình.`,
        type: 'WORKFORCE_REPORT',
        data: { projectId },
      });
    }
    await this.policy.afterCheckIn(projectId, project.name, vnDate(), counts.present, min);
    return this.workforce(projectId, userId);
  }
}
