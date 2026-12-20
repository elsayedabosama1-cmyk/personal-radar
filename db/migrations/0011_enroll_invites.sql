-- روابط تسجيل الأجهزة: رابط لمرة واحدة وصلاحية ساعة واحدة، يُخزَّن مُهشَّرًا.
-- إنشاء الرابط يحتاج جهازًا مسجَّلًا، فلا يمكن لأحد غير المستخدم إصدار دعوة.
-- رمز الاسترجاع (ENROLL_CODE) يعمل فقط حين لا يوجد أي جهاز نشط، فلا يُستخدم لإضافة جهاز ثانٍ.
CREATE TABLE IF NOT EXISTS enroll_invites (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  code_hash      TEXT NOT NULL UNIQUE,
  label          TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at     TEXT NOT NULL,
  used_at        TEXT,
  used_device_id INTEGER,
  revoked        INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_enroll_invites_hash ON enroll_invites(code_hash);
