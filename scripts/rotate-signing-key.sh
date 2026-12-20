#!/usr/bin/env bash
# تدوير مفتاح توقيع أندرويد: توليد مفتاح جديد، تخزينه كأسرار في GitHub، وإزالته من الشجرة.
# لا يطبع أي سرّ في المخرجات.
set -euo pipefail
cd "$(dirname "$0")/.."
REPO="elsayedabosama1-cmyk/personal-radar"
STORE="$HOME/.pr-android"
mkdir -p "$STORE"
chmod 700 "$STORE"
umask 077

TOKEN="$(cat "$HOME/.pr-token")"
export GH_TOKEN="$TOKEN"

if [ ! -f "$STORE/release.jks" ]; then
  PASS="$(openssl rand -base64 36 | tr -d '/+=\n' | cut -c1-28)"
  printf '%s' "$PASS" > "$STORE/store.pass"
  keytool -genkeypair -v \
    -keystore "$STORE/release.jks" \
    -alias personal-radar \
    -keyalg RSA -keysize 4096 -validity 10000 \
    -storepass "$PASS" -keypass "$PASS" \
    -dname "CN=PERSONAL RADAR, OU=Mobile, O=Personal Radar, L=Cairo, ST=Cairo, C=EG" \
    > "$STORE/keytool.log" 2>&1
  echo "keytool: تم توليد مفتاح جديد"
fi

base64 -w0 "$STORE/release.jks" > "$STORE/keystore.b64"
echo "keystore bytes: $(wc -c < "$STORE/release.jks")"

gh secret set ANDROID_KEYSTORE_BASE64 --repo "$REPO" < "$STORE/keystore.b64"
gh secret set ANDROID_KEYSTORE_PASSWORD --repo "$REPO" < "$STORE/store.pass"
gh secret set ANDROID_KEY_PASSWORD --repo "$REPO" < "$STORE/store.pass"
printf 'personal-radar' > "$STORE/alias.txt"
gh secret set ANDROID_KEY_ALIAS --repo "$REPO" < "$STORE/alias.txt"
echo "secrets: تم رفع ٤ أسرار"
gh secret list --repo "$REPO" | sed 's/ .*//'
