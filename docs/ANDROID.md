# تطبيق أندرويد (APK) — PERSONAL RADAR

## ما هو

غلاف WebView رفيع يفتح واجهة الرادار المستضافة على الـWorker (`https://personal-radar-api.elsayedabosama1.workers.dev`). لا منطق أعمال داخل التطبيق: نفس الشاشات العشرة، نفس الـAPI، نفس قاعدة D1. أي تحديث للواجهة يظهر في التطبيق فورًا بدون إعادة بناء APK.

| البند | القيمة |
| --- | --- |
| package | `com.elsayed.personalradar` |
| versionName / versionCode | `1.0.0` / `1` |
| minSdk / targetSdk | 24 (Android 7.0) / 34 |
| الاسم الظاهر | PERSONAL RADAR |
| التوقيع | v1 + v2 (`apksigner`)، شهادة SHA-256: `921747fad8d2272c9f1ed2e4ee9fd6edff98f90266873c8d8631350e9f823009` |
| الملف | `personal-radar-1.0.0.apk` — SHA-256 `b3f51171a4aef225511a44545ffb516c2accc0cf69080d8d9db999f73b243b6a` |

## الخصائص

- **RTL:** `android:supportsRtl="true"`، والاتجاه يتبع لغة الجهاز، والـWebView `LAYOUT_DIRECTION_LOCALE`.
- **منع http:** `usesCleartextTraffic="false"`، و`MIXED_CONTENT_NEVER_ALLOW`، و`allowFileAccess=false`، و`allowContentAccess=false`.
- **الجلسة:** كوكي `pr_session` (HttpOnly/SameSite/Secure) يعيش داخل WebView؛ الدخول مرة واحدة.
- **التنقل:** زر الرجوع في الجهاز يتنقل في تاريخ الواجهة أولًا ثم يخرج.
- **الروابط الخارجية:** أي رابط خارج نطاق التطبيق يفتح في المتصفح، والبريد/الهاتف عبر Intent.
- **شاشة خطأ عربية** بزر «إعادة المحاولة» عند انقطاع الشبكة، مع توضيح أن التطبيق لا يخزّن بيانات محلية.

## بناء الإصدار (بدون Gradle)

يحتاج: JDK 17 (فيه `javac`)، Android SDK مع `platforms;android-34` و`build-tools;34.0.0`.

```bash
SDK=/path/to/android-sdk
BT=$SDK/build-tools/34.0.0
PLATFORM=$SDK/platforms/android-34/android.jar

# 1) الموارد + المانيفست
$BT/aapt2 compile --dir res -o build/compiled/res.zip
$BT/aapt2 link -o build/base.apk -I $PLATFORM --manifest AndroidManifest.xml \
  -R build/compiled/res.zip --auto-add-overlay

# 2) الكود (javac ثم d8)
javac -encoding UTF-8 -source 8 -target 8 -classpath $PLATFORM -d build/classes \
  java/com/elsayed/personalradar/MainActivity.java
$BT/d8 --lib $PLATFORM --min-api 24 --output build/dex $(find build/classes -name '*.class')

# 3) التجميع + المحاذاة + التوقيع
cp build/base.apk build/app-unsigned.apk
(cd build && zip -q -j app-unsigned.apk dex/classes.dex)
$BT/zipalign -f -p 4 build/app-unsigned.apk build/app-aligned.apk
$BT/apksigner sign --ks personal-radar-release.jks --ks-key-alias personal-radar \
  --out personal-radar-1.0.0.apk build/app-aligned.apk
$BT/apksigner verify --print-certs personal-radar-1.0.0.apk
```

## التحقق الذي تم فعلًا

- `aapt2 dump badging`: الحزمة والإصدار والاسم والأيقونة والصلاحيات صحيحة.
- `apksigner verify`: التوقيع سليم (v1 + v2)، وبصمة الشهادة مطابقة لما هو مسجَّل أعلاه.
- `classes.dex` موجود داخل الـAPK، والموارد والأيقونات في كل الكثافات.
- **لم يُشغَّل على جهاز أو محاكي** (لا يوجد محاكي في بيئة البناء). أول تشغيل حقيقي على الهاتف هو الاختبار النهائي.

## مفتاح التوقيع

- المسار: `/home/sandbox/android/personal-radar-release.jks`، وكلمة المرور في `/home/sandbox/android/keystore-pass.txt` (صلاحيات 600).
- **لا بد من الاحتفاظ به:** أي تحديث لاحق يجب أن يُوقَّع بنفس المفتاح، وإلا رفض أندرويد التثبيت فوق النسخة القديمة (يلزم إلغاء تثبيت).

## رفع الإصدار

1. زد `android:versionCode` و`android:versionName` في `AndroidManifest.xml`.
2. أعد خطوات البناء أعلاه بنفس ملف المفتاح.
3. وثّق SHA-256 الجديد هنا.
