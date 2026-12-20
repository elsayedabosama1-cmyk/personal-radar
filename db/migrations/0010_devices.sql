-- أجهزة موثوقة بدل شاشة الدخول: كل جهاز يسجّل نفسه مرة واحدة برمز تسجيل، فيحصل على رمز جهاز
-- طويل الأمد يُخزَّن مُهشَّرًا (SHA-256) ويُرسَل ككوكي HttpOnly. لا كلمة مرور على الجهاز بعد ذلك.
-- إلغاء جهاز = revoked = 1، فيرجع الجهاز لشاشة القفل فورًا.
CREATE TABLE IF NOT EXISTS devices (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash   TEXT NOT NULL UNIQUE,
  label        TEXT,
  user_agent   TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_seen_at TEXT,
  expires_at   TEXT NOT NULL,
  revoked      INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_devices_hash ON devices(token_hash);
