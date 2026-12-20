-- أجهزة الإشعارات: التطبيق يسجّل جهازًا بمفتاح خاص، ويسأل الـWorker دوريًا عن التنبيهات الجديدة.
-- لا اعتماد على Google أو Firebase أو أي خدمة خارجية: الإشعار محلي على الجهاز، والمصدر هو جدول alerts.
CREATE TABLE IF NOT EXISTS push_devices (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  device_key         TEXT NOT NULL UNIQUE,
  label              TEXT,
  platform           TEXT NOT NULL DEFAULT 'android',
  enabled            INTEGER NOT NULL DEFAULT 1,
  last_seen_alert_id INTEGER NOT NULL DEFAULT 0,
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_poll_at       TEXT
);

CREATE INDEX IF NOT EXISTS idx_push_devices_key ON push_devices(device_key);
