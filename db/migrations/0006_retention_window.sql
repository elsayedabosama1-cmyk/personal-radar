-- نافذة التشغيل: آخر ٤٨ ساعة قابلة للتعديل من الإعدادات.
INSERT OR IGNORE INTO user_settings (key,value) VALUES
('retention.window_hours','48'),
('retention.reports_keep','1');
