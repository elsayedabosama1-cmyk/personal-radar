# المعمارية

## نظرة عامة

```
المتصفح (PWA / React)
        │  fetch /api/*
        ▼
Cloudflare Worker (worker/index.ts)
  ├─ Router + مصادقة جلسة (HttpOnly cookie موقّع)
  ├─ API: overview, topics, items, sources, locations, claims, reports, settings, alerts
  ├─ Collectors: rss, html, youtube, telegram
  ├─ Analysis: geo, cluster, trend, sentiment, claims, insights, reports, alerts
  └─ Cron (*/30) → runIngestion + تقارير حسب ساعة القاهرة
        │
        ▼
Cloudflare D1 (SQLite)
```

الواجهة تُنشر على Cloudflare Pages (ملفات ثابتة من `dist/`)، والـWorker يقدّم API فقط. في التطوير يعمل Vite proxy على `/api` نحو `127.0.0.1:8787`.

## مسار الجمع (ingestion)

1. `runIngestion` يقرأ المصادر المفعّلة المستحقة (`last_run_at + interval <= now`) أو مصدرًا واحدًا عند التشغيل اليدوي.
2. لكل مصدر: صف في `collection_runs` بحالة `running`، ثم الجامع المناسب حسب `platform`:
   - `rss` → `parseFeed` (يدعم RSS 2.0 وRDF وAtom، ويُنظّف HTML).
   - `website` → `extractLinks` من الصفحة العامة وفق `config_json.linkPattern`.
   - `youtube` → خلاصة القناة (Atom) أو صفحة نتائج البحث العامة، **بدون أي API أو مفتاح**.
   - `telegram` → معاينة `t.me/s/<channel>` العامة فقط.
3. `storeItems` يحسب `canonical_url` (بحذف معاملات التتبع)، و`content_hash`، ويطابق المواقع، ويصنّف الموضوع، ثم `INSERT OR IGNORE` (منع التكرار على مستوى `(canonical_url, content_hash)`).
4. نجاح المصدر يحدّث `last_success_at` ويصفّر العدّاد؛ الفشل يزيد `consecutive_failures` ويحوّل الحالة إلى `error` بعد 3 مرات، ويُسجَّل الخطأ نصًا في `sources.last_error` و`collection_runs.error`.
5. بعد الجمع: `assignPendingItems` يجمّع المنشورات الجديدة في قضايا.
6. `refreshTrend` لكل قضية تأثرت → لقطة في `trend_snapshots` وتحديث `topics.trend_score/trend_state`.
7. `refreshTopicInsights` → تقدير اتجاه النقاش، استخراج ادعاءات جديدة، تحديث الملخص.
8. `evaluateAlerts` → تنبيهات جديدة بقاعدة `dedupe_key` فريدة (قضية/نوع/يوم).
9. `pruneOldData` → سياسات الاحتفاظ.

## تجميع القضايا

`worker/analysis/cluster.ts`:

- `buildProfile`: توكنات عربية مُطبَّعة (إزالة تشكيل، توحيد الألف/الياء/التاء المربوطة)، بلا كلمات إيقاف، أول 18 كلمة كمفاتيح.
- `findBestTopic`: يقيّم كل قضية مفتوحة خلال نافذة 72 ساعة:
  `score = 0.45×تشابه الكلمات + 0.25×تطابق المكان + 0.15×تشابه العنوان + 0.15×قرب زمني − 0.15 (تعارض تصنيف)`
  ولا تُقبل المطابقة إلا بوجود **مرساة**: مكان مشترك، أو 3 كلمات مفتاحية مشتركة على الأقل.
- الحد الافتراضي 0.42 قابل للضبط (`cluster.similarity_threshold`).
- لا يوجد دمج تلقائي بين قضيتين؛ الدمج يدوي عبر API مع تسجيل `added_by='manual'`.

## مؤشر الترند

`worker/analysis/trend.ts` يحسب داخل نافذة قابلة للضبط (24 ساعة افتراضيًا):

- `signal_count` و`prev_signal_count` (النافذة السابقة)
- `velocity = signals / window_hours`، `acceleration = velocity − prev_velocity`
- `source_count` (تنوع المصادر)، `engagement_total` (من `engagement_json` عند توفره)
- `geo_relevance` (المحلة 1.0، الغربية 0.7، مصر 0.4، غير ذلك 0.15)
- `recency` و`diversity`

النتيجة 0–100 بوزن: إشارات 0.28، سرعة 0.20، تسارع 0.18، تنوع 0.14، جغرافي 0.10، حداثة 0.06، تفاعل 0.04.
الحالة: `declining` / `monitoring` / `rising` / `fast_growth` / `high_activity` وفق حدود في `user_settings`.

## التحليل النصي

- **اتجاه النقاش**: معجم كلمات (مؤيد/معارض/قلق/غاضب) → تسمية + درجة ثقة ≤ 0.85، ويُعرض دائمًا كتقدير.
- **الادعاءات**: تقسيم الجمل، وتقييم مؤشرات (قال/زعم/شائعة/متداول/أرقام) → مرشّحون بحالة `needs_verification`.
- **الملخص**: قالب يعتمد على العدّادات والتصنيف والنطاق واتجاه النقاش، مع تنبيه أنه آلي.

## الواجهة

- `App.tsx`: بوابة مصادقة + تنقّل جانبي (سطح المكتب) وشريط سفلي (الهاتف).
- كل صفحة تستخدم `useApi` (حالة تحميل/خطأ/فراغ) وتقرأ من API فقط.
- RTL كامل، تصميم داكن، متجاوب عند 1080/820 بكسل.
- PWA عبر `vite-plugin-pwa` (manifest + service worker + تثبيت + تخزين مؤقت للقراءة فقط لبعض مسارات API).
- إشعارات: `Notification API` + `registration.showNotification` عند الدعم، مع بديل نصي داخل الشريط الجانبي عند عدم الدعم.
- التقارير: عرض داخل التطبيق + تنزيل PDF عبر طباعة المتصفح (CSS خاص بالطباعة).
- الرادار الرئيسي يحدّث نفسه كل ٦٠ ثانية، وتُفحص التنبيهات الجديدة كل دقيقة لإظهار إشعار.

## الأمان

- كل مسار API (غير `/health` و`/auth/*`) يمر عبر `requireAuth`.
- كلمة المرور تُقارن كـ SHA-256 بتوقيت ثابت، والجلسة عشوائية 32 بايت مخزّنة مُهشّرة في `sessions`.
- حد 5 محاولات فاشلة لكل IP في 15 دقيقة.
- الأسرار في متغيرات/أسرار الـWorker فقط، ولا شيء منها في `src/`.
