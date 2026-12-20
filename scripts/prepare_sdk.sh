#!/usr/bin/env bash
# The GitHub runner already ships an Android SDK. We only make sure the licenses are accepted
# and try to pre-install the platform; if anything here fails, Gradle will download what it needs.
set -u
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/usr/local/lib/android/sdk}}"
echo "Android SDK folder: $SDK"
if [ -n "${GITHUB_ENV:-}" ]; then
  echo "ANDROID_HOME=$SDK" >> "$GITHUB_ENV"
  echo "ANDROID_SDK_ROOT=$SDK" >> "$GITHUB_ENV"
fi

mkdir -p "$SDK/licenses" 2>/dev/null
for h in 24333f8a63b6825ea9c5514f83c2829b004d1fee d56f5187479451eabf01fb78af6dfcb131a6481e 8933bad161af4178b1185d1a37fbf41ea5269c55; do
  grep -qs "$h" "$SDK/licenses/android-sdk-license" || printf '\n%s\n' "$h" >> "$SDK/licenses/android-sdk-license" 2>/dev/null
done
grep -qs 84831b9409646a918e30573bab4c9c91346d8abd "$SDK/licenses/android-sdk-preview-license" || printf '\n84831b9409646a918e30573bab4c9c91346d8abd\n' >> "$SDK/licenses/android-sdk-preview-license" 2>/dev/null

SDKM="$(ls -d "$SDK"/cmdline-tools/*/bin/sdkmanager 2>/dev/null | sort -V | tail -1)"
if [ -n "$SDKM" ]; then
  echo "sdkmanager: $SDKM"
  yes 2>/dev/null | "$SDKM" --licenses > /dev/null 2>&1 || true
  "$SDKM" "platforms;android-34" "build-tools;34.0.0" > /tmp/sdkmanager.log 2>&1 || { echo "sdkmanager could not pre-install (Gradle will try by itself):"; tail -n 5 /tmp/sdkmanager.log; }
else
  echo "no sdkmanager found - Gradle will download the SDK parts it needs"
fi
ls "$SDK/platforms" 2>/dev/null | head
ls "$SDK/build-tools" 2>/dev/null | head
exit 0
