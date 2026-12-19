# النشر

> **حالة المشروع:** لم يُنشر بعد. لا توجد موارد Cloudflare منشأة لهذا المشروع، ولم يُدفع أي شيء إلى أي حساب. الخطوات أدناه تُنفَّذ فقط بعد موافقة صاحب الحساب.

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
npx wrangler secret put ADMIN_PASSWORD      # كلمة مرور الدخول الشخصية
npx wrangler secret put SESSION_SECRET      # 32 حرفًا عشوائيًا على الأقل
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

1. `GET /api/health` → `database: connected`.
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
