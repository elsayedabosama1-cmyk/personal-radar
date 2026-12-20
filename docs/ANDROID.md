# تطبيق أندرويد (APK) — PERSONAL RADAR

## ما هو

غلاف WebView رفيع يفتح واجهة الرادار المستضافة على الـWorker (`https://personal-radar-api.elsayedabosama1.workers.dev`)، ومعه **إشعارات محلية** تعمل والتطبيق مقفول.

| البند | القيمة |
| --- | --- |
| package | `com.elsayed.personalradar` |
| versionName / versionCode | `1.1.0` / `2` |
| minSdk / targetSdk | 24 (Android 7.0) / 34 |
| الاسم الظاهر | PERSONAL RADAR |
| التوقيع | v1 + v2 (`apksigner`) |
| المفتاح | **ليس في المستودع.** يُقرأ من متغيرات البيئة / أسرار GitHub (انظر «تدوير مفتاح التوقيع» أدناه) |
| البناء | `android/build.sh` — بدون Gradle، يقرأ `ANDROID_KEYSTORE_PATH` أو `ANDROID_KEYSTORE_BASE64` + كلمات السر |

## تدوير مفتاح التوقيع (٢٠ ديسمبر ٢٠٢٦)

- المفتاح القديم كان مرفوعًا داخل المستودع (`android/keystore/personal-radar-release.jks` + كلمة سرّه في `keystore.properties`). أُزيل من الشجرة، ولم يُعد كتابة تاريخ git لأن تدوير المفتاح يجعله بلا قيمة.
- المفتاح الجديد (RSA 4096، صلاحية ١٠٠٠٠ يوم، alias `personal-radar`) مخزَّن في أسرار GitHub فقط:
  `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_PASSWORD`, `ANDROID_KEY_ALIAS`.
- البناء المحلي: صدّر المتغيرات الأربعة ثم `bash android/build.sh`. غياب المفتاح يُفشل البناء برسالة واضحة، ولا يُبنى APK غير موقّع.
- **على المستخدم:** إزالة تثبيت النسخة القديمة مرة واحدة (التوقيع تغيّر، وأندرويد يرفض التحديث فوق توقيع مختلف)، ثم تثبيت الـAPK الجديد.

## الإشعارات — كيف تعمل فعلاً

**لا Google، ولا Firebase، ولا Telegram، ولا أي خدمة خارجية.** المسار كله بين الجهاز والـWorker:

1. بعد تسجيل الدخول في الواجهة، يقرأ التطبيق كوكي الجلسة من الـWebView ويسجّل الجهاز مرة واحدة:
   `POST /api/push/register` → يرجع `device_key` ويُخزَّن في SharedPreferences.
2. جدولة دورية عبر `AlarmManager.setInexactRepeating` كل **١٥ دقيقة** (أقل مدة يسمح بها أندرويد لتنبيه متكرر غير دقيق).
3. عند الاستيقاظ: `GET /api/push/pending?key=…&limit=3` يرجع التنبيهات الأحدث من آخر مؤشر للجهاز، ويُقدّم المؤشر على الخادم حتى لا يتكرر التنبيه.
4. كل تنبيه يُعرض كإشعار محلي في قناة «تنبيهات الرادار» (أهمية عالية، اهتزاز). الضغط عليه يفتح ملف القضية مباشرة.
5. بعد إعادة تشغيل الجهاز أو تحديث التطبيق، `BootReceiver` يعيد الجدولة.

### الحدود التي يجب أن تُقال بصراحة

- **أندرويد قد يؤجل التنبيه** في وضع توفير البطارية (Doze) أو عند تفعيل «تحسين البطارية» للتطبيق. في أسوأ الحالات قد يتأخر الإشعار ساعات، وقد لا يصل قبل أن يفتح المستخدم التطبيق. هذا قيد نظام، وليس عطلًا في التطبيق.
- التنبيه يصل **بعد** أن ينشئ الـWorker التنبيه في جدول `alerts`، أي بعد دورة الجمع (٣٠ دقيقة) — فالتأخير الكلي = دورة الجمع + دورة الفحص.
- إذا سُجّل الخروج من التطبيق، يفشل التسجيل الجديد لكن المفتاح القديم يبقى يعمل؛ لإيقافه: `POST /api/push/disable`.
- لا توجد إشعارات فورية لحظية. هذه ليست FCM؛ هي استطلاع دوري بلا حساب ولا طرف ثالث.

## الخصائص

- **RTL:** `android:supportsRtl="true"`، واتجاه الـWebView يتبع لغة الجهاز.
- **منع http:** `usesCleartextTraffic="false"`، و`MIXED_CONTENT_NEVER_ALLOW`، و`allowFileAccess=false`، و`allowContentAccess=false`.
- **الجلسة:** كوكي `pr_session` داخل WebView؛ الدخول مرة واحدة.
- **التنقل:** زر الرجوع يتنقل في تاريخ الواجهة أولًا ثم يخرج.
- **الروابط الخارجية:** تُفتح في المتصفح.
- **شاشة خطأ عربية** بزر «إعادة المحاولة» عند انقطاع الشبكة.
- **إذن الإشعارات:** يُطلب مرة واحدة على Android 13+ (`POST_NOTIFICATIONS`). لو رُفض، التطبيق يعمل لكن بلا إشعارات.

## البناء

```bash
# يتطلب JDK 17 وAndroid SDK (platforms;android-34 وbuild-tools;34.0.0)
export ANDROID_SDK=$HOME/android/sdk
export JAVA_HOME=$HOME/android/jdk-17.0.21.1+2
cd android && ./build.sh     # ينتج personal-radar-1.1.0.apk موقّعًا
```

`build.sh` يشغّل: `aapt2 compile` → `aapt2 link --java` → `javac` → `d8` → `zipalign` → `apksigner`.

## التحقق الذي تم فعلًا

- `aapt2 dump badging`: الحزمة، الإصدار 1.1.0 (code 2)، الاسم، الأيقونة، والأذونات الأربعة.
- `aapt2 dump xmltree`: النشاط + مستقبلا `PollReceiver` و`BootReceiver` كما هي في المانيفست.
- `dexdump`: كل الأصناف موجودة (`Api`, `Notifications`, `PollReceiver`, `PollScheduler`, `BootReceiver`, `MainActivity`).
- `apksigner verify`: التوقيع سليم (v1 + v2).
- **مسار الإشعار مُتحقَّق على الخادم:** جهاز مسجَّل بمؤشر صفر استلم التنبيهات الحقيقية من `/api/push/pending` على الـWorker المنشور.
- **لم يُشغَّل على جهاز أو محاكي** (لا يوجد محاكي في بيئة البناء). أول تشغيل حقيقي على الهاتف هو الاختبار النهائي، وأول إشعار حقيقي هو الدليل.

## رفع الإصدار

1. زد `android:versionCode` و`android:versionName` في `android/app/AndroidManifest.xml`.
2. `cd android && ./build.sh` بنفس المفتاح.
3. وثّق SHA-256 الجديد هنا.

> **تنبيه:** 1.0.0 وُقّع بمفتاح آخر غير موجود الآن. لو كانت النسخة 1.0.0 مثبَّتة على الهاتف، لازم تُلغى قبل تثبيت 1.1.0 (مرة واحدة فقط).
