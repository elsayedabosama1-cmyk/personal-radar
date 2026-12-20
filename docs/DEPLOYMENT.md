# النشر

> **الحالة الفعلية (2026-12-20):** الموارد أُنشئت ونُشر الـWorker.
>
> | المورد | الاسم / المعرف | الحالة |
> | --- | --- | --- |
> | D1 database | `personal-radar-db` — `2c03f8fc-44ad-407b-a229-ec9dbce74ca6` | أُنشئت، وطُبِّقت عليها الترحيلات السبعة (14 جدول تطبيق) |
> | Worker | `personal-radar-api` | منشور ويعمل — `https://personal-radar-api.elsayedabosama1.workers.dev` |
> | الواجهة | تُخدَم من نفس الـWorker (Workers Static Assets) | منشورة مع الـWorker |
> | Cron Trigger | `*/30 * * * *` | مفعّل |
> | السر المستخدم | `ENROLL_CODE` (+ `ADMIN_PASSWORD` كاحتياطي) | رمز تسجيل الأجهزة مضبوط كـCloudflare Secret. لا توجد كلمة مرور على شاشة الدخول: اعتماد كل جهاز عشوائي 256-بت ويُخزَّن مُهشّرًا (SHA-256) في جدول `devices`. التفاصيل في `docs/AUTH.md` |
>
> `/api/health` يرد: `database: connected` و`schema_ready: true` و`readiness: ready` بعد تطبيق الترحيلات السبعة وبذور نافذة الاحتفاظ. قبل ذلك يرجع HTTP 503 مع `readiness: migrations_required` حتى لا يُعرض التطبيق كجاهز بقاعدة بلا جداول.
>
> **الترحيلات البعيدة مطبَّقة:** طُبِّقت الترحيلات السبعة على القاعدة البعيدة بعد تجدد حد الكتابة اليومي، والتحقق الفعلي عبر `/api/health` أعاد `schema_ready: true` و`readiness: ready`.
>
> **حماية SSRF:** كل عنوان يأتي من المستخدم (المصادر) يمر بفحص في `worker/lib/ssrf.ts` قبل أي طلب: http/https فقط، رفض localhost والنطاقات الداخلية وكل نطاقات IP الخاصة والمحجوزة، تحقق من عنوان IP بعد تحليل DNS، حد أقصى 3 تحويلات مع إعادة تحقق من كل وجهة، وحد لحجم الاستجابة (3 ميجابايت) وللمدة (20 ثانية). التفاصيل في `docs/SECURITY.md`.
>
> **مشروع Pages منفصل غير منشور:** الواجهة تُخدَم من الـWorker لتوحيد أصل الجلسة (كوكي عبر أصلين مختلفين تمنعه المتصفحات). إن أردت Pages لاحقًا فلا بد من وسيط `/api` على نفس النطاق.
>
> **اعتماد على توكن:** النشر يستخدم توكن Cloudflare محفوظًا في خزنة المستخدم باسم «Cloudflare API token — mirsad deploy» (Account.D1 + Account.Workers Scripts، مسموح للـsandbox). لو تغيّر أو أُلغي، أنشئ توكنًا بديلًا بنفس الصلاحيات وحدّثه في الخزنة.

## 1) إنشاء قاعدة D1 (مستقلة)

```bash
npx wrangler login
npx wrangler d1 create personal-radar-db
```

انسخ `database_id` الناتج إلى `wrangler.toml` مكان `00000000-0000-0000-0000-000000000000`.

## 2) تطبيق الترحيلات

```bash
npx wrangler d1 migrations apply personal-radar-db --remote
```

تحقق:

```bash
npx wrangler d1 execute personal-radar-db --remote \
  --command "SELECT COUNT(*) AS sources FROM sources; SELECT COUNT(*) AS locations FROM locations;"
```

## 3) الأسرار

```bash
npx wrangler secret put ENROLL_CODE         # رمز تسجيل الأجهزة (٣٢ بايت عشوائية)
# اختياري: رمز احتياطي بنفس الصلاحية حتى لا تُقفل خارج تطبيقك لو فقدت رابط التسجيل
npx wrangler secret put ADMIN_PASSWORD
# اختياري (غير مطلوب للتشغيل):
npx wrangler secret put YOUTUBE_API_KEY
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
```

لا تضع أي سر في `wrangler.toml` أو في ملفات `src/`.

## 4) نشر الـWorker

```bash
npm run typecheck && npm test && npm run build
npx wrangler deploy
```

سيعطيك رابطًا مثل `https://personal-radar-api.<subdomain>.workers.dev`. تحقق:

```bash
curl https://personal-radar-api.<subdomain>.workers.dev/api/health
```

يجب أن يُرجع `"database": "connected"`.

## 4-ب) بديل: نشر الواجهة على Pages (غير مستخدم حاليًا)

> حاليًا الواجهة تُخدَم من الـWorker نفسه. استخدم هذا القسم فقط لو قررت فصلها لاحقًا، وتذكّر أن الجلسة ستحتاج وسيط `/api` على نفس النطاق.

## 5) نشر الواجهة على Pages

```bash
npm run build
npx wrangler pages deploy dist --project-name personal-radar
```

ثم اضبط متغير البيئة `VITE_API_BASE` على رابط الـWorker قبل البناء:

```bash
VITE_API_BASE=https://personal-radar-api.<subdomain>.workers.dev npm run build
npx wrangler pages deploy dist --project-name personal-radar
```

> مهم: بدون `VITE_API_BASE` ستطلب الواجهة `/api` من نفس نطاق Pages، وهو لا يستضيف الـWorker.

## 6) التحقق بعد النشر

1. `GET /api/health` → HTTP 200 و`database: connected` و`schema_ready: true` و`readiness: ready`.
2. تسجيل الدخول بكلمة المرور.
3. **المصادر** → «تشغيل كل المصادر الآن» → يجب أن تظهر نتائج لكل مصدر.
4. **الرادار الرئيسي** → عدادات غير صفرية.
5. تحقق من حالة Cron: `npx wrangler deployments list` أو لوحة Cloudflare → Triggers.
6. تأكد أن `DEV_NO_AUTH` **غير مضبوط** في الإنتاج (يعمل فقط على localhost).

## الكلفة

- Workers Free: 100,000 طلب/يوم.
- D1 Free: 5 مليون قراءة/يوم، 100,000 كتابة/يوم.
- Cron كل 30 دقيقة = 48 تشغيلًا/يوم؛ كل تشغيل ≈ 10 مصادر × (طلب + كتابات) — داخل الحد المجاني بفارق كبير.
- Pages Free: نشر غير محدود تقريبًا للاستخدام الشخصي.
- لا يوجد أي مورد مدفوع، ولا مفاتيح مدفوعة.

## التراجع

```bash
npx wrangler rollback                 # إرجاع آخر نشر للـWorker
npx wrangler d1 delete personal-radar-db   # حذف القاعدة (لا رجعة) — بعد نسخة احتياطية فقط
```

## النسخ الاحتياطي

```bash
npx wrangler d1 export personal-radar-db --remote --output backup-$(date +%F).sql
```

## CI (GitHub Actions)

ملف الـworkflow جاهز لكنه محفوظ باسم `docs/ci.yml.example` وليس `.github/workflows/ci.yml`، لأن التوكن المستخدم للدفع بصلاحية `repo` فقط، وGitHub يرفض دفع ملفات workflow بدونه.

لتشغيل CI:
1. أنشئ توكنًا كلاسيكيًا بصلاحية `workflow` (إضافة إلى `repo`).
2. انقل الملف: `mkdir -p .github/workflows && cp docs/ci.yml.example .github/workflows/ci.yml`
3. commit وpush.

الملف يشغّل: `npm ci` ثم `npm run typecheck` ثم `npm test` ثم `npm run build`.
