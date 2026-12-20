# الاختبارات

## ما يعمل

```bash
npm run typecheck    # tsc للواجهة + Worker
npm test             # Vitest (57 اختبارًا في 6 ملفات)
npm run build        # بناء الإنتاج + PWA
npm run db:migrate:local
npm run worker:dev
```

## تغطية الاختبارات (tests/worker)

| الملف | يغطي |
| --- | --- |
| `text.test.ts` | تطبيع العربية، التوكنة، Jaccard، توحيد الروابط، تنظيف HTML، القص، slug (9 اختبارات) |
| `geo.test.ts` | مطابقة الأماكن، رفض الكلمات العامة («الجمهورية»، «الشركة»)، تحديد النطاق، تصنيف الموضوع (10 اختبارات) |
| `cluster-trend.test.ts` | مرساة التجميع (لا دمج بتشابه نصي فقط)، حد التشابه، حساب المؤشر والتسارع والحالة، قراءة الحدود من الإعدادات (7 اختبارات) |
| `collectors-analysis.test.ts` | تحليل RSS وAtom، استخراج روابط الصفحة العامة، خلاصة YouTube، تقدير اتجاه النقاش، استخراج الادعاءات (10 اختبارات) |
| `retention.test.ts` | نافذة الاحتفاظ: قراءة الإعدادات، القيم الشاذة، الحد الأقصى، وحساب حد الحذف (4 اختبارات) |
| `ssrf.test.ts` | حماية SSRF: localhost، نطاقات IPv4/IPv6 الخاصة، عنوان metadata، بروتوكول غير http، نطاق يُحلّ إلى IP خاص، بيانات دخول في العنوان، تحويلة إلى IP خاص، تجاوز حد التحويلات، تجاوز حجم الاستجابة، ونطاق عام شغال (16 اختبارًا) |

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

## آخر تشغيل موثّق (2026-12-20، بعد نافذة ٤٨ ساعة)

```
npx tsc -p tsconfig.app.json --noEmit && npx tsc -p tsconfig.worker.json --noEmit   → OK
npx vitest run    → 6 ملفات ناجحة، 57 اختبارًا ناجحًا، 0 فاشل
npx vite build    → ✓ built in 192ms — precache 15 ملفًا (336 KiB) + sw.js
```

اختبار نافذة الاحتفاظ على بيانات وهمية (موثّق بالتفصيل):

```
POST /api/maintenance/prune {"dryRun": true}  → items 59, topics 44, claims 1, snapshots 1, alerts 1
POST /api/maintenance/prune {"dryRun": false} → نفس الأعداد، ثم:
  الصفوف الوهمية = 0، والبيانات الحديثة باقية (216 عنصرًا، 52 قضية، 3 تنبيهات)
```

## اختبارات لم تُنفَّذ بعد (تحتاج بيئة)

- **إرسال تليجرام**: يحتاج `TELEGRAM_BOT_TOKEN` و`TELEGRAM_CHAT_ID`. الكود موجود، ولم يُرسل أي رسالة حقيقية.
- **يوتيوب (بدون API)**: تحليل خلاصة القناة مغطّى باختبار وحدة. صفحة البحث العامة لم تُختبر آليًا بعد (تحتاج شبكة)، وتُسجَّل كخطأ عند فشلها.
- **Cron على Cloudflare**: يحتاج نشرًا. محليًا يمكن تجربته بـ`curl http://127.0.0.1:8787/cdn-cgi/local/scheduled`.
- **E2E في المتصفح**: غير موجود (لا Playwright في البيئة الحالية).
- **اختبار الأداء تحت حمل**: غير موجود.

## الاختبارات المطلوبة قبل أي نشر

1. `npm run typecheck && npm test && npm run build` — يجب أن تنجح.
2. بعد النشر: `/api/health` → `database: connected`.
3. تسجيل جهاز برمز التسجيل ثم تشغيل كل المصادر والتحقق من أن كل مصدر يعرض `last_success_at`.
4. التأكد من أن `DEV_NO_AUTH` غير مضبوط في الإنتاج.
5. مراجعة عيّنة من القضايا المصنفة «المحلة» يدويًا للتأكد من عدم وجود أخطاء جغرافية.

## اختبارات الواجهة والبيانات على النسخة المنشورة (سكربتات)

ثلاثة سكربتات تشغيلية تعمل ضد الخادم الحقيقي (تحتاج `puppeteer-core` وChrome، ورمز التسجيل في ملف عبر `--pass-file`):

| السكربت | ما يفحصه | آخر نتيجة |
| --- | --- | --- |
| `scripts/ui-responsive.mjs` | الشاشات العشرة × ٤ مقاسات (360/390/768/1280): HTTP 200، لا تمرير أفقي، لا رسالة خطأ، المحتوى المتوقع ظاهر، عنوان رئيسي موجود، لا شاشة دخول. يحفظ صورة لكل شاشة وتقرير JSON | **40/40 ناجح** |
| `scripts/ui-flows.mjs` | القفل (رمز خاطئ وصحيح)، صفات كوكي الجهاز، 401 بلا اعتماد، التنقل بين ٩ شاشات، الرجوع في التاريخ، إخراج الجهاز وإبطال اعتماده، اعتماد تالف في المتصفح | **19/19 ناجح** |
| `scripts/data-integrity.mjs` | الروابط مطلقة وقابلة للتحليل، لا تكرار بعد توحيد الروابط، لا عناوين مكررة، لا وقت نشر مستقبلي، كل منشور له وقت رصد، نسبة توفر وقت النشر، فحص حياة عيّنة روابط | **11/11 ناجح** |

```bash
node scripts/ui-responsive.mjs --out /downloads/ui
node scripts/ui-flows.mjs
node scripts/data-integrity.mjs
```

### إصلاحات ناتجة عن هذه الفحوص

1. **تمرير أفقي على الموبايل:** الشريط الجانبي المخفي كان يوسّع الصفحة إلى 874px في شاشة 360px → `visibility:hidden` عند الإغلاق + `overflow-x:clip` على الغلاف.
2. **فيض صفحة المصادر:** صفوف المصدر لا تلتف والنصوص الطويلة (روابط الخلاصات) لا تتكسر → `flex-wrap` للصفوف و`overflow-wrap:anywhere`.
3. **وقت نشر مستقبلي:** خلاصة فيتو تكتب توقيتها المحلي (UTC+2) بلا منطقة زمنية فيُقرأ UTC → أُضيف `sanitizePublishedAt` الذي يرفض أي توقيت بعد الآن بهامش ٥ دقائق ويرجعه `null` فتستخدم الواجهة وقت الرصد. نظّفنا 16 صفًا قديمًا.
