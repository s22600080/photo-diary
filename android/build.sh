#!/bin/sh
# 필요: aapt, android-sdk-platform-23, dalvik-exchange, apksigner, zipalign, JDK
set -e
cd "$(dirname "$0")"
J=/usr/lib/android-sdk/platforms/android-23/android.jar
rm -rf out; mkdir -p out/classes out/gen
aapt package -f -m -J out/gen -M AndroidManifest.xml -S res -I $J
javac -nowarn -encoding UTF-8 -source 8 -target 8 -bootclasspath $J -d out/classes out/gen/com/mydiary/photolog/R.java src/com/mydiary/photolog/*.java
dalvik-exchange --dex --min-sdk-version=26 --output=out/classes.dex out/classes
aapt package -f -0 arsc -M AndroidManifest.xml -S res -I $J --min-sdk-version 26 --target-sdk-version 34 -F out/unsigned.apk
(cd out && aapt add unsigned.apk classes.dex >/dev/null)
zipalign -f 4 out/unsigned.apk out/aligned.apk
[ -f debug.keystore ] || keytool -genkeypair -keystore debug.keystore -storepass android -keypass android -alias key -keyalg RSA -keysize 2048 -validity 10000 -dname CN=diary
apksigner sign --ks debug.keystore --ks-pass pass:android --out out/diary.apk out/aligned.apk
