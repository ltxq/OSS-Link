#!/bin/sh
# Builds build/OSSLink-<version>.apk with nothing but the Android SDK (build-tools and one platform) and a JDK.
#   ANDROID_HOME=... JDK=.../bin sh remote/android/build.sh
# KEYSTORE and KEYPASS sign it for a release. Without them a key for tests is made in build/.
set -e
cd "$(dirname "$0")/../.."
[ -n "$JDK" ] || JDK="$JAVA_HOME/bin"
TOOLS=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
JAR=$(ls -d "$ANDROID_HOME"/platforms/*/android.jar | sort -V | tail -1)
API=$(echo "$JAR" | sed 's/.*android-\([0-9]*\).*/\1/')
VERSION=$(cat VERSION)
CODE=$(echo "$VERSION" | awk -F. '{print $1*10000+$2*100+$3}')
exe() { if [ -f "$TOOLS/$1.exe" ]; then echo "$TOOLS/$1.exe"; else echo "$TOOLS/$1"; fi; }
O=build/android
rm -rf "$O" && mkdir -p "$O/classes" "$O/dex"
"$(exe aapt2)" compile --dir remote/android/res -o "$O/res.zip"
"$(exe aapt2)" link -o "$O/a.apk" --java "$O/gen" -I "$JAR" --manifest remote/android/AndroidManifest.xml -A remote/web --min-sdk-version 26 --target-sdk-version "$API" \
  --version-code "$CODE" --version-name "$VERSION" "$O/res.zip"
"$JDK/javac" -nowarn --release 17 -encoding UTF-8 -cp "$JAR" -d "$O/classes" $(find remote/android/src "$O/gen" -name '*.java')
"$JDK/java" -cp "$TOOLS/lib/d8.jar" com.android.tools.r8.D8 --release --min-api 26 --lib "$JAR" --output "$O/dex" $(find "$O/classes" -name '*.class')
(cd "$O/dex" && "$JDK/jar" uf ../a.apk classes.dex)
"$(exe zipalign)" -f 4 "$O/a.apk" "$O/b.apk"
NAME="OSSLink-$VERSION"
if [ -z "$KEYSTORE" ]; then
  # Its name says so: a later one with the real key can't be put over it.
  NAME="$NAME-test"
  KEYSTORE=build/test.keystore KEYPASS=android
  [ -f "$KEYSTORE" ] || "$JDK/keytool" -genkeypair -keystore "$KEYSTORE" -storepass "$KEYPASS" -alias osslink -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=OSS Link test" 2>/dev/null
fi
KEYPASS="$KEYPASS" "$JDK/java" -jar "$TOOLS/lib/apksigner.jar" sign --ks "$KEYSTORE" --ks-pass env:KEYPASS --out "build/$NAME.apk" "$O/b.apk"
echo "built build/$NAME.apk"
