# قاعدة البيانات (D1)

المخطط في `db/migrations`:

| الملف | المحتوى |
| --- | --- |
| `0001_init.sql` | 14 جدولًا مع المفاتيح الأجنبية |
| `0002_indexes.sql` | فهارس القراءة والتجميع |
| `0003_seed_sources.sql` | 18 مصدرًا (10 مفعّلة + 8 تحتاج إعدادًا) |
| `0004_seed_locations.sql` | بذرة قاموس المحلة والغربية |
| `0005_seed_settings.sql` | حدود المؤشرات والتنبيهات والتقارير |

## الجداول

### `sources`
كل مصدر مع `platform` (rss/website/youtube/telegram/facebook/instagram/tiktok/x)، `kind`، `scope`، `access`، `status`، `interval_minutes`، `enabled`، `config_json`، وحقول الصحة: `last_run_at`, `last_success_at`, `last_error`, `consecutive_failures`.

### `collected_items`
المنشورات المرصودة. مفاتيح مهمة:
- `canonical_url` (بحذف utm/fbclid/الهاش)
- `content_hash` = SHA-256(canonical_url + title)
- `title_hash` للكشف السريع عن التكرار
- `geo_scope` (`mahalla`/`gharbia`/`egypt`/`other`)
- `locations_json` (المطابقات مع نوعها)
- `engagement_json` (مشاهدات/إعجابات عند توفرها فقط)
- `processing_status` (`pending`/`assigned`/`skipped`)
- قيد فريد `(canonical_url, content_hash)` يمنع التكرار على مستوى القاعدة.

لا تُخزَّن نسخ كاملة من محتوى المنصات: الحد الأقصى `excerpt` 600 حرف و`body` 8000 حرف (لا يُستخدم حاليًا لجمع المنصات)، والاعتماد على الرابط والتوقيت والبيانات الوصفية.

### `topics`
ملفات القضايا: `title`, `summary`, `category`, `geo_scope`, `primary_location_id`, `keywords_json`, `item_count`, `source_count`, `first_seen_at`, `last_activity_at`, `trend_score`, `trend_state`, `sentiment_label`, `sentiment_score`, `confidence`, `status` (`open`/`merged`/`archived`), `merged_into_id`.

### `topic_items`
ربط القضية بالمنشورات مع `similarity` و`added_by` (`auto`/`manual`) — يسمح بمعرفة أي ربط آلي وأي ربط يدوي.

### `locations`
قاموس جغرافي: `name`, `aliases_json`, `kind` (governorate/city/district/village/street/facility/hospital/school/service/club/landmark), `parent_id`, `governorate`, `scope`, `active`, `needs_review`.

### `entities`
جهات وأشخاص عامون ومنشآت (للاستخدام المستقبلي في الربط).

### `trend_snapshots`
لقطة لكل حساب مؤشر: `signal_count`, `prev_signal_count`, `source_count`, `velocity`, `acceleration`, `engagement_total`, `geo_relevance`, `score`, `state`, `components_json`.

### `claim_checks`
ادعاءات: `claim_text`, `status` (`confirmed`/`unverified`/`misleading`/`needs_verification`), `confidence`, `reason`, `evidence_json`, `reviewer_note`, `last_reviewed_at`.

### `alerts`
تنبيهات: `type` (`new_topic`/`surge`/`acceleration`/`development`/`claim_review`), `severity`, `dedupe_key` فريد, `status` (`pending`/`sent`/`pending_config`/`read`/`dismissed`), `channel`, `sent_at`.

### `reports`
تقارير: `kind` (`morning`/`evening`/`manual`), `period_start`, `period_end`, `body_md`, `data_json`, `channel`, `sent_at`.

### `user_settings`
مفتاح/قيمة لكل الحدود: `trend.*`, `cluster.*`, `alerts.*`, `reports.*`, `retention.*`, `ai.enabled`, `paid_services.enabled`.

### `collection_runs`
سجل كل تشغيل مصدر: `status`, `items_found`, `items_new`, `error`, `started_at`, `finished_at`.

### `sessions` و`login_attempts`
جلسات مُهشّرة (`token_hash`) مع `expires_at` و`revoked`، ومحاولات دخول للحد من التخمين.

## سياسات الاحتفاظ — نافذة آخر ٤٨ ساعة

التطبيق يعمل بنافذة زمنية واحدة قابلة للتعديل من الإعدادات: `retention.window_hours` (افتراضيًا **48** ساعة).

**أثناء الجمع:** أي عنصر تاريخ نشره أقدم من النافذة يُتجاهل ولا يُخزَّن (`storeItems` يقارن `published_at` بحد النافذة).

**بعد كل دورة جمع (وفي أي تشغيل يدوي):** `pruneOldData` يحذف:

| البيانات | القاعدة |
| --- | --- |
| `collected_items` | `COALESCE(published_at, collected_at) < cutoff` |
| `topics` | بلا منشورات، أو `last_activity_at < cutoff` |
| `claim_checks` | `created_at < cutoff` (أو بالتبعية عند حذف القضية) |
| `trend_snapshots` | `captured_at < cutoff` |
| `alerts` | `created_at < cutoff` |
| `collection_runs` | `started_at < cutoff` |
| `login_attempts` | أقدم من ٧ أيام |

**التقارير (`reports`) لا تُحذف.** هي ملخصات نصية وليست بيانات خام، وحجمها صغير، والرجوع إليها مفيد للمقارنة الزمنية. التوصية: الاحتفاظ بها، مع تنظيف يدوي اختياري بعد شهور.

**الاختبار:** نقطة نهاية `POST /api/maintenance/prune` تقبل `{"dryRun": true}` وتعيد أعداد ما سيُحذف دون حذف شيء، ثم `{"dryRun": false}` للتنفيذ.

**أثر التكلفة:** تقليل الصفوف المكتوبة والمحفوظة على D1 يقلل استهلاك حد الكتابة اليومي (٥٠٠ ألف صف/يوم على الخطة المجانية) وحد التخزين.

## الترحيلات

```bash
npm run db:migrate:local     # محليًا
npm run db:migrate:remote    # بعد إنشاء D1 على Cloudflare
```
