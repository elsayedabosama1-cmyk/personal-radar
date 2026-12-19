# مصادر البيانات

## القاعدة

- لا يُستخدم أي مسار يتجاوز تسجيل الدخول أو الحماية التقنية.
- لا تُجمع مجموعات خاصة أو بيانات غير متاحة للعامة.
- لا تُنزَّل وسائط أو تُعاد نشرها تلقائيًا.
- المصدر الذي يحتاج مفتاحًا أو موافقة يظهر بحالة `needs_setup` ولا يُدّعى أنه يعمل.

## المصادر المفحوصة والمفعّلة (فُحصت فعليًا بتاريخ 2026-12-20)

| المفتاح | الاسم | النوع | النطاق | ملاحظات |
| --- | --- | --- | --- | --- |
| `gnews-mahalla` | أخبار المحلة الكبرى (Google News RSS) | RSS بحث | المحلة | `q=المحلة الكبرى when:3d` — ~100 عنصر |
| `gnews-ghazl` | غزل المحلة (Google News RSS) | RSS بحث | المحلة | `q=غزل المحلة when:3d` |
| `gnews-gharbia` | أخبار الغربية (Google News RSS) | RSS بحث | الغربية | `q=الغربية مصر when:3d` |
| `gnews-egypt` | أخبار مصر (Google News RSS) | RSS بحث | مصر | `q=مصر when:1d` |
| `aljazeera` | الجزيرة نت | RSS | إقليمي | خلاصة إنجليزية عامة |
| `bbc-arabic` | BBC عربي | RSS | إقليمي | 24 عنصرًا |
| `france24-ar` | فرانس 24 عربي | RSS | إقليمي | 24 عنصرًا |
| `madamasr` | مدى مصر | RSS | مصر | 10 عناصر |
| `egyptindependent` | Egypt Independent | RSS | مصر | 10 عناصر |
| `masrawy-home` | مصراوي — الصفحة الرئيسية | صفحة عامة | مصر | استخراج عناوين وروابط فقط (بدون وقت نشر) |

**ملاحظة على Google News RSS:** يعطي تغطية واسعة لكنها محدودة بما يفهرسه Google، والعنوان يأتي بصيغة «العنوان - اسم المصدر» (يُفصل آليًا). الرابط يمر عبر نطاق Google ثم يُحوَّل عند الفتح.

## مصادر مضافة لكنها مطفأة

| المفتاح | السبب |
| --- | --- |
| `yt-onsport`, `yt-koraplus` | قنوات رياضية عامة (خلاصات Atom بدون مفتاح). مطفأة حتى يقرر المستخدم لأنها ليست محلية بالكامل. |

## مصادر تحتاج إعدادًا (لم تُنفَّذ)

| المفتاح | المطلوب | سبب التعطيل |
| --- | --- | --- |
| `yt-search-mahalla` | `YOUTUBE_API_KEY` | بحث YouTube يحتاج مفتاحًا وحصة. الكود موجود ويُستخدم تلقائيًا عند إضافة المفتاح. |
| `facebook-mahalla` | تطبيق Meta + مراجعة صلاحيات | لا واجهة عامة مسموحة لجمع المنشورات. Meta Content Library ليست متاحة تلقائيًا لحساب شخصي. |
| `instagram-mahalla` | Instagram Graph API | يحتاج حساب أعمال/صلاحيات. |
| `tiktok-mahalla` | TikTok Research API | للمشروعات البحثية المؤهلة فقط. |
| `x-mahalla` | X API (مدفوعة) | الخدمات المدفوعة معطّلة افتراضيًا. |
| `telegram-mahalla` | أسماء قنوات عامة في `config_json.channels` | الجامع يقرأ `t.me/s/<channel>` فقط. لم تُضف قنوات بعد. |

## مصادر رُفضت أثناء الفحص (للسجل)

محاولات فتح خلاصات لمواقع مصرية (youm7، cairo24، elbalad، dostor، albawabhnews، elfagr، akhbarak، alwafd، rosaelyoussef، masress، almasryalyoum) أعادت 403/404/301 أو محتوى غير صالح من بيئة التشغيل. لم تُضف كي لا تظهر كعاملّة. يمكن للمستخدم إضافتها لاحقًا من واجهة المصادر بعد التحقق.

## إضافة مصدر جديد

من شاشة **المصادر** أو عبر API:

```bash
curl -X POST http://127.0.0.1:8787/api/sources \
  -H 'Content-Type: application/json' \
  -d '{"key":"my-feed","name":"خلاصة محلية","platform":"rss","kind":"feed","url":"https://example.com/rss","scope":"mahalla","category":"local","intervalMinutes":30}'
```

لصفحة عامة:

```json
{
  "key": "site-home",
  "name": "موقع محلي",
  "platform": "website",
  "kind": "page",
  "url": "https://example.com/",
  "config": { "linkPattern": "/news/", "minTitleLength": 25, "maxItems": 20 }
}
```

لقناة YouTube (بدون مفتاح):

```json
{
  "key": "yt-channel",
  "name": "قناة محلية",
  "platform": "youtube",
  "kind": "channel",
  "url": "https://www.youtube.com/feeds/videos.xml?channel_id=UCxxxxxxxxxxxxxxxxxxxxxx",
  "scope": "mahalla"
}
```

## الحدود

- لا يمكن معرفة عدد المنشورات الحقيقي على أي منصة من هذه المصادر.
- التفاعل (مشاهدات/إعجابات) متاح فقط لخلاصات YouTube (مشاهدات) وليس لبقية المصادر.
- توقيت النشر غير متاح لصفحات الويب العامة، ويُستخدم وقت الرصد بدلًا منه مع توضيح ذلك في الواجهة.
