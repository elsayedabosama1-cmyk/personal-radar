# الاختبارات

## ما يعمل

```bash
npm run typecheck    # tsc للواجهة + Worker
npm test             # Vitest (36 اختبارًا)
npm run build        # بناء الإنتاج + PWA
npm run db:migrate:local
npm run worker:dev
```

## تغطية الاختبارات (tests/worker)

| الملف | يغطي |
| --- | --- |
| `text.test.ts` | تطبيع العربية، التوكنة، Jaccard، توحيد الروابط، تنظيف HTML، القص، slug |
| `geo.test.ts` | مطابقة الأماكن، رفض الكلمات العامة («الجمهورية»، «الشركة»)، تحديد النطاق، تصنيف الموضوع |
| `cluster-trend.test.ts` | مرساة التجميع (لا دمج بتشابه نصي فقط)، حد التشابه، حساب المؤشر والتسارع والحالة، قراءة الحدود من الإعدادات |
| `collectors-analysis.test.ts` | تحليل RSS وAtom، استخراج روابط الصفحة العامة، خلاصة YouTube، تقدير اتجاه النقاش، استخراج الادعاءات |

## اختبار تكامل يدوي موثّق (تم فعليًا)

```bash
rm -rf .wrangler/state
npm run db:migrate:local
npm run worker:dev &          # في نافذة أخرى
curl -s http://127.0.0.1:8787/api/health
curl -s -X POST http://127.0.0.1:8787/api/ingest/run \
     -H 'Content-Type: application/json' -d '{"force":true}'
curl -s 'http://127.0.0.1:8787/api/topics?scope=mahalla&limit=5'
```

النتيجة الموثّقة في التشغيل الفعلي:

```
sourcesRun: 10، sourcesFailed: 0
itemsFound: 336، itemsNew: 273
topicsCreated: 94، topicsUpdated: 26
alertsCreated: 4
```

| المصدر | النتيجة |
| --- | --- |
| gnews-mahalla | ok — 38 عنصرًا، 38 جديدًا |
| gnews-ghazl | ok — 60 عنصرًا، 40 جديدًا |
| gnews-gharbia | ok — 60 عنصرًا، 39 جديدًا |
| gnews-egypt | ok — 60 عنصرًا، 38 جديدًا |
| aljazeera | ok — 25 عنصرًا |
| bbc-arabic | ok — 24 عنصرًا |
| france24-ar | ok — 24 عنصرًا |
| madamasr | ok — 10 عناصر |
| egyptindependent | ok — 10 عناصر |
| masrawy-home | ok — 25 عنصرًا |

## اختبارات لم تُنفَّذ بعد (تحتاج بيئة)

- **إرسال تليجرام**: يحتاج `TELEGRAM_BOT_TOKEN` و`TELEGRAM_CHAT_ID`. الكود موجود، ولم يُرسل أي رسالة حقيقية.
- **يوتيوب (بدون API)**: تحليل خلاصة القناة مغطّى باختبار وحدة. صفحة البحث العامة لم تُختبر آليًا بعد (تحتاج شبكة)، وتُسجَّل كخطأ عند فشلها.
- **Cron على Cloudflare**: يحتاج نشرًا. محليًا يمكن تجربته بـ`curl http://127.0.0.1:8787/cdn-cgi/local/scheduled`.
- **E2E في المتصفح**: غير موجود (لا Playwright في البيئة الحالية).
- **اختبار الأداء تحت حمل**: غير موجود.

## الاختبارات المطلوبة قبل أي نشر

1. `npm run typecheck && npm test && npm run build` — يجب أن تنجح.
2. بعد النشر: `/api/health` → `database: connected`.
3. تسجيل الدخول ثم تشغيل كل المصادر والتحقق من أن كل مصدر يعرض `last_success_at`.
4. التأكد من أن `DEV_NO_AUTH` غير مضبوط في الإنتاج.
5. مراجعة عيّنة من القضايا المصنفة «المحلة» يدويًا للتأكد من عدم وجود أخطاء جغرافية.
