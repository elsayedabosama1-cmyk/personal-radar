-- إعادة الحالة الأصلية لبيانات اختبار E2E قبل كل تشغيل (قاعدة محلية فقط).
DELETE FROM reports WHERE id = 9001;
DELETE FROM alerts WHERE id IN (9001, 9002);
DELETE FROM claim_checks WHERE id = 9001;
DELETE FROM trend_snapshots WHERE id IN (9001, 9002);
DELETE FROM topic_items WHERE topic_id IN (9001, 9002, 9003) OR item_id IN (9001, 9002, 9003, 9004);
DELETE FROM collected_items WHERE id IN (9001, 9002, 9003, 9004);
DELETE FROM topics WHERE id IN (9001, 9002, 9003);
DELETE FROM locations WHERE name LIKE 'منطقة اختبار E2E%';
UPDATE user_settings SET value = '15' WHERE key = 'trend.threshold_rising';
UPDATE sources SET interval_minutes = 30 WHERE id = 1;
DELETE FROM login_attempts;
DELETE FROM sessions;
DELETE FROM devices;
DELETE FROM enroll_invites;
DELETE FROM rate_events;
DELETE FROM push_devices;
