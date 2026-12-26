#!/bin/bash
# Собирает dist/dere-arena.html (один файл) и dist/dere-arena.apk (Android).
# Для apk нужны: apt install aapt apksigner zipalign dalvik-exchange default-jdk-headless
# и ANDROID_JAR: android.jar из Android SDK или org.robolectric:android-all (API 34).
# Ключ подписи хранится вне репозитория: KEYSTORE, KEYPASS.
set -euo pipefail
cd "$(dirname "$0")"; mkdir -p dist
python3 - <<'PY'
import re
h = open('index.html', encoding='utf-8').read()
read = lambda p: open(p, encoding='utf-8').read()
h = re.sub(r'<link rel="stylesheet" href="([^"]+)">', lambda m: '<style>' + read(m[1]) + '</style>', h)
h = re.sub(r'<script src="([^"]+)"></script>', lambda m: '<script>' + read(m[1]) + '</script>', h)
open('dist/dere-arena.html', 'w', encoding='utf-8').write(h)
PY
echo "готово: dist/dere-arena.html"
[ -n "${ANDROID_JAR:-}" ] || { echo "ANDROID_JAR не задан, apk пропущен"; exit 0; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
mkdir -p "$T/assets" "$T/classes"
cp -r index.html style.css fonts.css js vendor "$T/assets/"
javac -nowarn --release 8 -classpath "$ANDROID_JAR" -d "$T/classes" android/src/app/derearena/*.java
dalvik-exchange --dex --min-sdk-version=24 --output="$T/classes.dex" "$T/classes"
aapt package -f -M android/AndroidManifest.xml -S android/res -A "$T/assets" -I "$ANDROID_JAR" -F "$T/raw.apk"
(cd "$T" && aapt add raw.apk classes.dex >/dev/null)
zipalign -f 4 "$T/raw.apk" "$T/aligned.apk"
KEYSTORE=${KEYSTORE:-$HOME/.dere-arena.jks}; KEYPASS=${KEYPASS:-android}
[ -f "$KEYSTORE" ] || keytool -genkeypair -keystore "$KEYSTORE" -storepass "$KEYPASS" -keypass "$KEYPASS" -alias game -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Dere Arena" 2>/dev/null
apksigner sign --ks "$KEYSTORE" --ks-pass "pass:$KEYPASS" --out dist/dere-arena.apk "$T/aligned.apk"
echo "готово: dist/dere-arena.apk"
