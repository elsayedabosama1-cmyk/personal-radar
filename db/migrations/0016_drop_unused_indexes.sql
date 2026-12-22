-- حذف فهرسين مش مستخدمين في أي استعلام (موافقة المالك ٢٢ ديسمبر ٢٠٢٦، بإثبات EXPLAIN):
--   idx_items_canonical  → مكرر: UNIQUE(canonical_url, content_hash) بيغطي أول عمود.
--   idx_items_title_hash → مفيش استعلام بيفلتر بـtitle_hash؛ الكود بيكتبه وخلاص.
-- التوفير المقاس: ~٤٤٠٠ صف كتابة أقل في اليوم (−٧٫٣٪ من كتابة الرادار).
-- الرجوع: CREATE INDEX لو احتجناه تاني.
DROP INDEX IF EXISTS idx_items_canonical;
DROP INDEX IF EXISTS idx_items_title_hash;
