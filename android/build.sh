#!/usr/bin/env bash
# بناء APK بدون Gradle: aapt2 + javac + d8 + zipalign + apksigner.
#
# مفتاح التوقيع لم يعد داخل المستودع. يُقرأ من متغيرات البيئة (أسرار GitHub Actions):
#   ANDROID_KEYSTORE_PATH / ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_PASSWORD, ANDROID_KEY_ALIAS
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_SDK:-$HOME/android/sdk}"
BT="$SDK/build-tools/34.0.0"
PLATFORM="$SDK/platforms/android-34/android.jar"
JAVA_HOME="${JAVA_HOME:-$HOME/android/jdk-17.0.21.1+2}"
PATH="$JAVA_HOME/bin:$PATH"
VERSION="${APP_VERSION:-1.2.1}"
OUT="build"
APK_NAME="personal-radar-${VERSION}.apk"

# مفتاح التوقيع: من متغيرات البيئة فقط.
STORE="${ANDROID_KEYSTORE_PATH:-$HOME/.pr-android/release.jks}"
if [ -n "${ANDROID_KEYSTORE_BASE64:-}" ]; then
  STORE="$(mktemp -d)/release.jks"
  printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 -d > "$STORE"
fi
STOREPASS="${ANDROID_KEYSTORE_PASSWORD:-}"
KEYPASS="${ANDROID_KEY_PASSWORD:-${ANDROID_KEYSTORE_PASSWORD:-}}"
ALIAS="${ANDROID_KEY_ALIAS:-personal-radar}"

if [ ! -f "$STORE" ] || [ -z "$STOREPASS" ]; then
  echo "لا يوجد مفتاح توقيع: اضبط ANDROID_KEYSTORE_PATH/BASE64 وANDROID_KEYSTORE_PASSWORD." >&2
  exit 2
fi

rm -rf "$OUT"; mkdir -p "$OUT/compiled" "$OUT/classes" "$OUT/dex" "$OUT/gen"
"$BT/aapt2" compile --dir app/res -o "$OUT/compiled/res.zip"
"$BT/aapt2" link -o "$OUT/base.apk" -I "$PLATFORM" --manifest app/AndroidManifest.xml -R "$OUT/compiled/res.zip" --java "$OUT/gen" --auto-add-overlay --min-sdk-version 24 --target-sdk-version 34 --version-code 4 --version-name 1.2.1
javac -encoding UTF-8 -source 8 -target 8 -nowarn -classpath "$PLATFORM" -d "$OUT/classes" $(find app/java "$OUT/gen" -name '*.java')
"$BT/d8" --lib "$PLATFORM" --min-api 24 --output "$OUT/dex" $(find "$OUT/classes" -name '*.class')
cp "$OUT/base.apk" "$OUT/app-unsigned.apk"
(cd "$OUT" && zip -q -j app-unsigned.apk dex/classes.dex)
"$BT/zipalign" -f -p 4 "$OUT/app-unsigned.apk" "$OUT/app-aligned.apk"
"$BT/apksigner" sign --ks "$STORE" --ks-key-alias "$ALIAS" --ks-pass "pass:$STOREPASS" --key-pass "pass:$KEYPASS" --out "$APK_NAME" "$OUT/app-aligned.apk"
"$BT/apksigner" verify --print-certs "$APK_NAME" | head -4
echo "OK $APK_NAME"
