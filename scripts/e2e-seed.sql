-- بيانات اختبار E2E فقط — تُحمَّل على قاعدة D1 المحلية (--local) ولا تُستخدم في الإنتاج.
-- معرّفات ثابتة (9000+) لتكون النتائج قابلة للتكرار، وكل الأوامر idempotent.

INSERT OR IGNORE INTO topics
  (id, slug, title, summary, category, geo_scope, keywords_json, item_count, source_count,
   first_seen_at, last_activity_at, trend_score, trend_state, sentiment_label, confidence, status)
VALUES
  (9001, 'e2e-water-mahalla', 'انقطاع مياه بشارع البحر في المحلة الكبرى', 'شكاوى متكررة من انقطاع المياه في شارع البحر.', 'water', 'mahalla', '["مياه","شارع البحر"]', 2, 2,
   strftime('%Y-%m-%dT%H:%M:%fZ','now','-6 hours'), strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 hours'), 42, 'rising', 'قلق', 0.62, 'open'),
  (9002, 'e2e-prices-egypt', 'ارتفاع أسعار السلع في الأسواق المصرية', 'متابعة أسعار السلع الأساسية.', 'prices', 'egypt', '["أسعار","أسواق"]', 1, 1,
   strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 hours'), strftime('%Y-%m-%dT%H:%M:%fZ','now','-3 hours'), 18, 'monitoring', 'محايد', 0.4, 'open'),
  (9003, 'e2e-ghazl-match', 'غزل المحلة يفوز في الدوري', 'نتيجة مباراة غزل المحلة.', 'sports', 'mahalla', '["غزل المحلة","الدوري"]', 1, 1,
   strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 days'), strftime('%Y-%m-%dT%H:%M:%fZ','now','-20 hours'), 55, 'fast_growth', 'مؤيد', 0.7, 'open');

INSERT OR IGNORE INTO collected_items
  (id, source_id, url, canonical_url, title, excerpt, author, platform, published_at, collected_at,
   content_hash, title_hash, geo_scope, category, topic_id, processing_status)
VALUES
  (9001, 1, 'https://example.com/e2e/water-1', 'https://example.com/e2e/water-1', 'انقطاع المياه عن شارع البحر', 'أهالي شارع البحر يشكون انقطاع المياه.', 'صفحة المحلة', 'rss',
   strftime('%Y-%m-%dT%H:%M:%fZ','now','-5 hours'), strftime('%Y-%m-%dT%H:%M:%fZ','now','-5 hours'), 'e2ehash9001', 'e2etitle9001', 'mahalla', 'water', 9001, 'assigned'),
  (9002, 2, 'https://example.com/e2e/water-2', 'https://example.com/e2e/water-2', 'شكوى مياه جديدة بالمحلة', 'استمرار الشكاوى من ضعف المياه.', 'صفحة ثانية', 'rss',
   strftime('%Y-%m-%dT%H:%M:%fZ','now','-4 hours'), strftime('%Y-%m-%dT%H:%M:%fZ','now','-4 hours'), 'e2ehash9002', 'e2etitle9002', 'mahalla', 'water', 9001, 'assigned'),
  (9003, 1, 'https://example.com/e2e/prices-1', 'https://example.com/e2e/prices-1', 'أسعار السلع اليوم', 'أسعار السوق المحلي.', 'صفحة اقتصادية', 'rss',
   strftime('%Y-%m-%dT%H:%M:%fZ','now','-3 hours'), strftime('%Y-%m-%dT%H:%M:%fZ','now','-3 hours'), 'e2ehash9003', 'e2etitle9003', 'egypt', 'prices', 9002, 'assigned'),
  (9004, 2, 'https://example.com/e2e/ghazl-1', 'https://example.com/e2e/ghazl-1', 'غزل المحلة يهزم منافسه', 'فوز مهم في الدوري.', 'صفحة رياضية', 'rss',
   strftime('%Y-%m-%dT%H:%M:%fZ','now','-20 hours'), strftime('%Y-%m-%dT%H:%M:%fZ','now','-20 hours'), 'e2ehash9004', 'e2etitle9004', 'mahalla', 'sports', 9003, 'assigned');

INSERT OR IGNORE INTO topic_items (topic_id, item_id, similarity, added_by) VALUES
  (9001, 9001, 1, 'auto'), (9001, 9002, 0.71, 'auto'), (9002, 9003, 1, 'auto'), (9003, 9004, 1, 'auto');

INSERT OR IGNORE INTO trend_snapshots
  (id, topic_id, captured_at, window_hours, signal_count, prev_signal_count, source_count, velocity, acceleration, score, state)
VALUES
  (9001, 9001, strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 hours'), 24, 6, 2, 2, 3.5, 1.2, 42, 'rising'),
  (9002, 9001, strftime('%Y-%m-%dT%H:%M:%fZ','now','-8 hours'), 24, 3, 1, 2, 1.5, 0.4, 30, 'rising');

INSERT OR IGNORE INTO claim_checks (id, topic_id, claim_text, status, confidence, reason)
VALUES (9001, 9001, 'المياه مقطوعة عن شارع البحر بالكامل منذ ثلاثة أيام.', 'needs_verification', 0.35, 'لا يوجد إعلان رسمي بعد.');

INSERT OR IGNORE INTO alerts (id, topic_id, type, severity, title, body, dedupe_key, status, channel)
VALUES
  (9001, 9001, 'new_topic', 'important', 'قضية جديدة: انقطاع مياه بشارع البحر', 'ظهرت قضية محلية جديدة.', 'e2e-alert-9001', 'pending', 'in_app'),
  (9002, 9003, 'surge', 'info', 'ارتفاع مفاجئ في قضية غزل المحلة', 'زيادة الإشارات خلال ساعتين.', 'e2e-alert-9002', 'read', 'in_app');

INSERT OR IGNORE INTO reports (id, kind, period_start, period_end, title, body_md, channel)
VALUES (9001, 'manual', strftime('%Y-%m-%dT%H:%M:%fZ','now','-12 hours'), strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'تقرير فوري (اختبار)', '# تقرير فوري\n\n## أهم القضايا\n- انقطاع مياه بشارع البحر\n- غزل المحلة يفوز\n', 'in_app');
