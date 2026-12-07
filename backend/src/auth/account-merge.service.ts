import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ProjectRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

type Tx = Prisma.TransactionClient;

/** Vai trò "mạnh" hơn được giữ khi cả 2 tài khoản cùng là thành viên 1 dự án. */
const ROLE_RANK: Record<ProjectRole, number> = { OWNER: 4, MAIN_CONTRACTOR: 3, SUPERVISOR: 2, SUB_CONTRACTOR: 1 };

export interface MergeResult {
  keptUserId: string;
  removedUserId: string;
  moved: Record<string, number>;
}

/**
 * Gộp tài khoản `dropId` vào `keepId`: chuyển MỌI dữ liệu tham chiếu tới user (dự án, lời mời,
 * gói, hoa hồng, ảnh, bình luận…) rồi xoá user cũ — tất cả trong 1 transaction.
 *
 * An toàn: các khoá ngoại tới User không có onDelete Cascade nên nếu sót bảng nào, lệnh xoá user
 * cuối cùng sẽ lỗi khoá ngoại → cả transaction rollback, không để dữ liệu nửa vời. Bảng có ràng buộc
 * unique theo user (thành viên dự án, lời mời, đánh giá, điểm danh, đội thợ, Drive) được xử lý trùng
 * trước khi chuyển.
 *
 * Gọi từ: AuthService.register (tự gộp tài khoản "tạo sẵn do được mời" — xem điều kiện ở đó) và
 * AdminController (admin gộp tay sau khi đã xác minh chủ tài khoản).
 */
@Injectable()
export class AccountMergeService {
  constructor(private prisma: PrismaService) {}

  async merge(keepId: string, dropId: string, opts: { allowPasswordSetup?: boolean } = {}): Promise<MergeResult> {
    if (keepId === dropId) throw new BadRequestException('Không thể gộp 1 tài khoản với chính nó');
    return this.prisma.$transaction(async (tx) => {
      const [keep, drop] = await Promise.all([
        tx.user.findUnique({ where: { id: keepId } }),
        tx.user.findUnique({ where: { id: dropId } }),
      ]);
      if (!keep || !drop) throw new NotFoundException('Không tìm thấy tài khoản');
      if (keep.passwordHash && drop.passwordHash) {
        throw new BadRequestException('Cả 2 tài khoản đều đã đặt mật khẩu — không gộp tự động được');
      }
      const moved: Record<string, number> = {};
      const count = (k: string, n: number) => n && (moved[k] = (moved[k] ?? 0) + n);

      await this.mergeMemberships(tx, keepId, dropId, count);
      await this.mergeUniquePerUser(tx, keepId, dropId, count);

      // Các bảng không có ràng buộc unique theo user — đổi thẳng.
      const simple: [string, Promise<{ count: number }>][] = [
        ['notification', tx.notification.updateMany({ where: { userId: dropId }, data: { userId: keepId } })],
        ['evidence', tx.evidence.updateMany({ where: { uploaderId: dropId }, data: { uploaderId: keepId } })],
        ['approval', tx.approval.updateMany({ where: { approverId: dropId }, data: { approverId: keepId } })],
        ['comment', tx.comment.updateMany({ where: { authorId: dropId }, data: { authorId: keepId } })],
        ['defect', tx.defect.updateMany({ where: { raisedById: dropId }, data: { raisedById: keepId } })],
        ['materialProposal', tx.materialProposal.updateMany({ where: { proposerId: dropId }, data: { proposerId: keepId } })],
        ['materialCheckPhoto', tx.materialCheckPhoto.updateMany({ where: { uploaderId: dropId }, data: { uploaderId: keepId } })],
        ['materialBatchComment', tx.materialBatchComment.updateMany({ where: { authorId: dropId }, data: { authorId: keepId } })],
        ['materialLog', tx.materialLog.updateMany({ where: { reportedById: dropId }, data: { reportedById: keepId } })],
        ['materialDayNote', tx.materialDayNote.updateMany({ where: { authorId: dropId }, data: { authorId: keepId } })],
        ['subscription', tx.subscription.updateMany({ where: { userId: dropId }, data: { userId: keepId } })],
        ['commissionBeneficiary', tx.commission.updateMany({ where: { beneficiaryUserId: dropId }, data: { beneficiaryUserId: keepId } })],
        ['commissionSource', tx.commission.updateMany({ where: { sourceUserId: dropId }, data: { sourceUserId: keepId } })],
        ['withdrawal', tx.withdrawal.updateMany({ where: { userId: dropId }, data: { userId: keepId } })],
        ['planChangeRequested', tx.planChangeRequest.updateMany({ where: { requestedById: dropId }, data: { requestedById: keepId } })],
        ['planChangeDecided', tx.planChangeRequest.updateMany({ where: { decidedById: dropId }, data: { decidedById: keepId } })],
        ['activityLog', tx.activityLog.updateMany({ where: { actorId: dropId }, data: { actorId: keepId } })],
        ['workforceReport', tx.workforceReport.updateMany({ where: { sentById: dropId }, data: { sentById: keepId } })],
        ['projectMessage', tx.projectMessage.updateMany({ where: { authorId: dropId }, data: { authorId: keepId } })],
        ['inviteSent', tx.projectInvite.updateMany({ where: { inviterId: dropId }, data: { inviterId: keepId } })],
        ['reviewGiven', tx.review.updateMany({ where: { reviewerId: dropId }, data: { reviewerId: keepId } })],
        // Cột id trơn (không khai báo quan hệ) — vẫn phải đổi, nếu không sẽ trỏ tới user đã xoá.
        ['projectBilling', tx.project.updateMany({ where: { billingOwnerId: dropId }, data: { billingOwnerId: keepId } })],
        ['aiUsage', tx.aiUsage.updateMany({ where: { userId: dropId }, data: { userId: keepId } })],
        ['materialLogRevision', tx.materialLogRevision.updateMany({ where: { editedById: dropId }, data: { editedById: keepId } })],
        ['extraCost', tx.extraCost.updateMany({ where: { createdById: dropId }, data: { createdById: keepId } })],
        // Người được drop giới thiệu → chuyển sang keep (trừ chính keep, tránh tự giới thiệu mình).
        ['referral', tx.user.updateMany({ where: { referredById: dropId, id: { not: keepId } }, data: { referredById: keepId } })],
      ];
      for (const [k, p] of simple) count(k, (await p).count);

      // Gộp hồ sơ: giữ thông tin của keep, chỉ lấy từ drop những gì keep còn thiếu. Phải xoá
      // email/SĐT khỏi drop trước vì 2 cột đều unique.
      await tx.user.update({ where: { id: dropId }, data: { email: null, phone: null, telegramLinkCode: null } });
      await tx.user.update({
        where: { id: keepId },
        data: {
          email: keep.email ?? drop.email,
          phone: keep.phone ?? drop.phone,
          passwordHash: keep.passwordHash ?? drop.passwordHash,
          signupRole: keep.signupRole ?? drop.signupRole,
          telegramChatId: keep.telegramChatId ?? drop.telegramChatId,
          pushToken: keep.pushToken ?? drop.pushToken,
          avatarUrl: keep.avatarUrl ?? drop.avatarUrl,
          bio: keep.bio ?? drop.bio,
          serviceArea: keep.serviceArea ?? drop.serviceArea,
          availableForHire: keep.availableForHire || drop.availableForHire,
          offeredRoles: [...new Set([...keep.offeredRoles, ...drop.offeredRoles])],
          referredById:
            keep.referredById ?? (drop.referredById && drop.referredById !== keepId ? drop.referredById : null),
          // Admin đã xác minh chủ tài khoản: đăng xuất phiên OTP cũ để khách đăng ký lại = đặt mật khẩu
          // (AuthService.register chặn "nhận" tài khoản đã từng đăng nhập — xem chống chiếm tài khoản).
          ...(opts.allowPasswordSetup && !(keep.passwordHash ?? drop.passwordHash) ? { refreshTokenHash: null } : {}),
        },
      });
      // Đăng xuất luôn mọi phiên của keep cho khớp refreshTokenHash = null ở trên (phiên của drop
      // tự xoá theo cascade khi xoá user).
      if (opts.allowPasswordSetup && !(keep.passwordHash ?? drop.passwordHash)) {
        await tx.authSession.deleteMany({ where: { userId: keepId } });
      }
      await tx.user.delete({ where: { id: dropId } });
      return { keptUserId: keepId, removedUserId: dropId, moved };
    }, { timeout: 30_000 });
  }

  /** Thành viên dự án: trùng dự án thì giữ 1 bản ghi (vai trò mạnh hơn, gộp hạng mục/bước được gán) và chuyển đội thợ/báo cáo đội sang. */
  private async mergeMemberships(tx: Tx, keepId: string, dropId: string, count: (k: string, n: number) => unknown) {
    const dropMembers = await tx.projectMember.findMany({ where: { userId: dropId } });
    for (const dm of dropMembers) {
      const km = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId: dm.projectId, userId: keepId } } });
      if (!km) {
        await tx.projectMember.update({ where: { id: dm.id }, data: { userId: keepId } });
        count('projectMember', 1);
        continue;
      }
      const stronger = ROLE_RANK[dm.role] > ROLE_RANK[km.role];
      await tx.projectMember.update({
        where: { id: km.id },
        data: {
          role: stronger ? dm.role : km.role,
          teamType: km.teamType ?? dm.teamType,
          assignedPhaseCodes: [...new Set([...km.assignedPhaseCodes, ...dm.assignedPhaseCodes])],
          assignedStepIds: [...new Set([...km.assignedStepIds, ...dm.assignedStepIds])],
        },
      });
      count('teamWorker', (await tx.teamWorker.updateMany({ where: { projectMemberId: dm.id }, data: { projectMemberId: km.id } })).count);
      // Báo cáo đội unique theo (thành viên, ngày): ngày nào keep đã có báo cáo thì giữ của keep.
      const reports = await tx.teamDailyReport.findMany({ where: { projectMemberId: dm.id } });
      for (const r of reports) {
        const clash = await tx.teamDailyReport.findUnique({ where: { projectMemberId_date: { projectMemberId: km.id, date: r.date } } });
        if (!clash) { await tx.teamDailyReport.update({ where: { id: r.id }, data: { projectMemberId: km.id } }); count('teamDailyReport', 1); }
      }
      await tx.projectMember.delete({ where: { id: dm.id } });
      count('projectMemberDeduped', 1);
    }
  }

  /** Bảng unique theo user: chuyển nếu keep chưa có, trùng thì giữ bản của keep. */
  private async mergeUniquePerUser(tx: Tx, keepId: string, dropId: string, count: (k: string, n: number) => unknown) {
    for (const inv of await tx.projectInvite.findMany({ where: { inviteeId: dropId } })) {
      const clash = await tx.projectInvite.findUnique({ where: { projectId_inviteeId: { projectId: inv.projectId, inviteeId: keepId } } });
      if (!clash) {
        await tx.projectInvite.update({ where: { id: inv.id }, data: { inviteeId: keepId } });
        count('inviteReceived', 1);
        continue;
      }
      // Cả 2 cùng được mời vào 1 dự án (VD mời bằng email gán B-05, bằng SĐT gán B-04): gộp thành 1
      // lời mời — vai trò mạnh hơn + cộng dồn hạng mục/bước, lời mời còn chờ được ưu tiên giữ.
      const stronger = ROLE_RANK[inv.role] > ROLE_RANK[clash.role];
      await tx.projectInvite.update({
        where: { id: clash.id },
        data: {
          role: stronger ? inv.role : clash.role,
          teamType: clash.teamType ?? inv.teamType,
          assignedPhaseCodes: [...new Set([...clash.assignedPhaseCodes, ...inv.assignedPhaseCodes])],
          assignedStepIds: [...new Set([...clash.assignedStepIds, ...inv.assignedStepIds])],
          ...(clash.status !== 'PENDING' && inv.status === 'PENDING' ? { status: 'PENDING', respondedAt: null } : {}),
        },
      });
      await tx.projectInvite.delete({ where: { id: inv.id } });
      count('inviteMerged', 1);
    }
    for (const rv of await tx.review.findMany({ where: { revieweeId: dropId } })) {
      const clash = await tx.review.findUnique({ where: { projectId_revieweeId: { projectId: rv.projectId, revieweeId: keepId } } });
      if (clash) await tx.review.delete({ where: { id: rv.id } });
      else { await tx.review.update({ where: { id: rv.id }, data: { revieweeId: keepId } }); count('reviewReceived', 1); }
    }
    for (const c of await tx.attendanceCheckIn.findMany({ where: { submittedBy: dropId } })) {
      const clash = await tx.attendanceCheckIn.findUnique({
        where: { projectId_submittedBy_date: { projectId: c.projectId, submittedBy: keepId, date: c.date } },
      });
      if (clash) await tx.attendanceCheckIn.delete({ where: { id: c.id } });
      else { await tx.attendanceCheckIn.update({ where: { id: c.id }, data: { submittedBy: keepId } }); count('attendanceCheckIn', 1); }
    }
    for (const cm of await tx.crewMember.findMany({ where: { ownerId: dropId } })) {
      const clash = await tx.crewMember.findUnique({ where: { ownerId_phone: { ownerId: keepId, phone: cm.phone } } });
      if (clash) await tx.crewMember.delete({ where: { id: cm.id } });
      else { await tx.crewMember.update({ where: { id: cm.id }, data: { ownerId: keepId } }); count('crewMember', 1); }
    }
    // Drive: cùng 1 tài khoản Google ở cả 2 → giữ bản của keep, trỏ các dự án đang dùng bản của drop sang.
    for (const d of await tx.googleDriveAccount.findMany({ where: { userId: dropId } })) {
      const clash = await tx.googleDriveAccount.findUnique({ where: { userId_googleUserId: { userId: keepId, googleUserId: d.googleUserId } } });
      if (clash) {
        await tx.project.updateMany({ where: { driveAccountId: d.id }, data: { driveAccountId: clash.id } });
        await tx.googleDriveAccount.delete({ where: { id: d.id } });
      } else {
        await tx.googleDriveAccount.update({ where: { id: d.id }, data: { userId: keepId } });
        count('googleDriveAccount', 1);
      }
    }
  }
}
