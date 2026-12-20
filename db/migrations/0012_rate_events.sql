-- عدّاد حدّ المعدّل: صفوف قصيرة العمر تُنظَّف في الصيانة الدورية.
-- إضافي فقط: لا يمسّ أي جدول قائم.
CREATE TABLE IF NOT EXISTS rate_events (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  bucket TEXT NOT NULL,
  key    TEXT NOT NULL,
  at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_rate_events_lookup ON rate_events(bucket, key, at);
