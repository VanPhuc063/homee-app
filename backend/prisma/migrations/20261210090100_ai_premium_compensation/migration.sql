-- Tắt AI (tài liệu yêu cầu 10/12/2026): ai đã mua AI Premium được tặng 1 tháng gói "Theo tháng",
-- nối tiếp sau gói đang còn hạn (nếu có). Chạy lại không tạo trùng nhờ transactionId cố định.
INSERT INTO "Subscription" ("id", "userId", "plan", "store", "productId", "status", "isAutoRenewing", "transactionId", "startedAt", "expiresAt", "createdAt")
SELECT
  md5(random()::text || clock_timestamp()::text || ai."userId")::uuid::text,
  ai."userId",
  'STANDARD_MONTHLY',
  'APPLE',
  'com.homee.standard.monthly',
  'ACTIVE',
  false,
  'admin-grant-ai-off-' || ai."userId",
  GREATEST(now(), COALESCE(cur."maxExpires", now())),
  GREATEST(now(), COALESCE(cur."maxExpires", now())) + interval '30 days',
  now()
FROM (
  SELECT DISTINCT "userId" FROM "Subscription" WHERE "plan" = 'AI_PREMIUM' AND "status" = 'ACTIVE'
) ai
LEFT JOIN (
  SELECT "userId", MAX("expiresAt") AS "maxExpires"
  FROM "Subscription"
  WHERE "status" = 'ACTIVE' AND "plan" <> 'AI_PREMIUM' AND "expiresAt" > now()
  GROUP BY "userId"
) cur ON cur."userId" = ai."userId"
ON CONFLICT ("transactionId") DO NOTHING;
