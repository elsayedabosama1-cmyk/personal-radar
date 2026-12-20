#!/usr/bin/env bash
# بناء APK بدون Gradle: aapt2 + javac + d8 + zipalign + apksigner.
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_SDK:-$HOME/android/sdk}"
BT="$SDK/build-tools/34.0.0"
PLATFORM="$SDK/platforms/android-34/android.jar"
JAVA_HOME="${JAVA_HOME:-$HOME/android/jdk-17.0.21.1+2}"
PATH="$JAVA_HOME/bin:$PATH"
OUT="build"
APK_NAME="personal-radar-1.1.0.apk"
rm -rf "$OUT"; mkdir -p "$OUT/compiled" "$OUT/classes" "$OUT/dex" "$OUT/gen"
"$BT/aapt2" compile --dir app/res -o "$OUT/compiled/res.zip"
"$BT/aapt2" link -o "$OUT/base.apk" -I "$PLATFORM" --manifest app/AndroidManifest.xml -R "$OUT/compiled/res.zip" --java "$OUT/gen" --auto-add-overlay
javac -encoding UTF-8 -source 8 -target 8 -nowarn -classpath "$PLATFORM" -d "$OUT/classes" $(find app/java "$OUT/gen" -name '*.java')
"$BT/d8" --lib "$PLATFORM" --min-api 24 --output "$OUT/dex" $(find "$OUT/classes" -name '*.class')
cp "$OUT/base.apk" "$OUT/app-unsigned.apk"
(cd "$OUT" && zip -q -j app-unsigned.apk dex/classes.dex)
"$BT/zipalign" -f -p 4 "$OUT/app-unsigned.apk" "$OUT/app-aligned.apk"
STOREPASS=$(sed -n 's/^storePassword=//p' keystore/keystore.properties)
KEYPASS=$(sed -n 's/^keyPassword=//p' keystore/keystore.properties)
"$BT/apksigner" sign --ks keystore/personal-radar-release.jks --ks-key-alias personal-radar --ks-pass "pass:$STOREPASS" --key-pass "pass:$KEYPASS" --out "$APK_NAME" "$OUT/app-aligned.apk"
"$BT/apksigner" verify --print-certs "$APK_NAME" | head -4
echo "OK $APK_NAME"
