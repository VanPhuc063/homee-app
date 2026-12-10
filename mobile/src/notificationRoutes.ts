import type { Notification } from './types';

/**
 * Map `type` + `data` của 1 Notification sang route để bấm vào là nhảy thẳng tới màn liên quan,
 * thay vì chỉ đánh dấu đã đọc rồi thôi. `data` là JSON tự do (xem NotificationsService backend),
 * nên phải ép kiểu + kiểm tra tồn tại field trước khi dùng.
 *
 * Vài loại (PROPOSAL_CREATED/DECIDED) chưa có màn riêng ở mobile nên tạm điều hướng về tổng quan
 * dự án — sẽ trỏ đúng hơn khi màn Đề xuất vật liệu được xây.
 */
export function resolveNotificationRoute(n: Notification): string | null {
  const data = (n.data ?? {}) as Record<string, unknown>;
  const projectId = typeof data.projectId === 'string' ? data.projectId : null;
  const stepId = typeof data.stepId === 'string' ? data.stepId : null;
  const evidenceId = typeof data.evidenceId === 'string' ? data.evidenceId : null;

  switch (n.type) {
    case 'STEP_SUBMITTED':
    case 'STEP_REJECTED':
    case 'STEP_APPROVED':
    case 'MENTION':
      // Tag trong bình luận ảnh báo cáo → mở thẳng ảnh đó
      if (evidenceId) return `/photo/${evidenceId}`;
      return stepId ? `/step/${stepId}` : null;

    case 'DEFECT_CREATED':
    case 'DEFECT_UPDATED':
      return projectId ? `/defects/${projectId}` : null;

    case 'MATERIAL_CHECK_SUBMITTED':
    case 'MATERIAL_CHECK_DECIDED':
      return projectId ? `/material-check/${projectId}` : null;

    case 'PAYMENT_CONFIRMED':
    case 'PAYMENT_ELIGIBLE':
      return projectId ? `/payments/${projectId}` : null;

    case 'SUBSCRIPTION_TRIAL':
    case 'SUBSCRIPTION_ACTIVATED':
      return '/subscription';

    case 'PLAN_APPROVED':
    case 'PROPOSAL_CREATED':
    case 'PROPOSAL_DECIDED':
      return projectId ? `/project/${projectId}` : null;

    case 'PLAN_CHANGE_REQUESTED':
      return projectId ? `/plan-changes/${projectId}` : null;
    case 'PLAN_CHANGE_APPROVED':
    case 'PLAN_CHANGE_REJECTED':
    case 'PHASE_ADDED':
    case 'PHASE_REMOVED':
    case 'STEP_ADDED':
    case 'STEP_REMOVED':
    case 'PHASE_DURATION_CHANGED':
    case 'PHASE_REORDERED':
      return projectId ? `/plan/${projectId}` : null;

    case 'ZALO_LINK_PENDING':
    case 'DRIVE_BOT_STATUS':
      return projectId ? `/report-channel/${projectId}` : null;
    case 'ZALO_DAY_PLAN':
    case 'ZALO_DAY_PENDING':
      return projectId ? `/zalo-day/${projectId}${typeof data.date === 'string' ? `?date=${data.date}` : ''}` : null;
    case 'REPORT_REMINDER':
    case 'REPORT_MISSED':
    case 'REPORT_OFF_REQUESTED':
    case 'REPORT_OFF_DECIDED':
      return projectId ? `/project/${projectId}/reports` : null;
    case 'WEEKLY_REPORT':
      return projectId ? `/weekly-reports/${projectId}` : null;
    case 'REPORT_MONTHLY':
      return projectId ? `/report-month/${projectId}${typeof data.month === 'string' ? `?month=${data.month}` : ''}` : null;
    case 'WORKFORCE_SHORT':
    case 'WORKFORCE_LATE':
    case 'WORKFORCE_SUMMARY':
      return projectId ? `/workforce-summary/${projectId}${typeof data.date === 'string' ? `?date=${data.date}` : ''}` : null;
    case 'WORKFORCE_POLICY':
      return projectId ? `/workforce-policy/${projectId}` : null;
    case 'DAILY_PROGRESS_REMINDER':
      return projectId ? `/project/${projectId}` : null;

    case 'INVITE_ACCEPTED':
    case 'INVITE_DECLINED':
      return projectId ? `/project/${projectId}/members` : null;

    case 'INVITE_RECEIVED':
    case 'REVIEW_RECEIVED':
      return '/profile';

    case 'TEAM_REPORT_SUBMITTED':
      return projectId ? `/teams/${projectId}` : null;

    case 'PROJECT_CHAT':
      return projectId ? `/project/${projectId}?chat=1` : null;

    case 'AI_DAILY_SUMMARY':
      return projectId ? `/ai-alerts/${projectId}` : null;

    default:
      return null;
  }
}
