#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

for name in LDT_KEYSTORE_PATH LDT_KEYSTORE_PASSWORD LDT_KEY_ALIAS LDT_KEY_PASSWORD; do
  if [[ -z "${!name:-}" ]]; then
    echo "Missing required signing environment variable: $name" >&2
    echo "Set all LDT_* signing variables before building a release APK." >&2
    exit 3
  fi
done
if [[ ! -f "$LDT_KEYSTORE_PATH" ]]; then
  echo "Keystore not found: $LDT_KEYSTORE_PATH" >&2
  exit 4
fi
if [[ -z "${ANDROID_HOME:-}" && -z "${ANDROID_SDK_ROOT:-}" ]]; then
  echo "Install Android SDK and set ANDROID_HOME or ANDROID_SDK_ROOT." >&2
  exit 2
fi
node -e 'if (Number(process.versions.node.split(".")[0]) < 24) process.exit(1)' || { echo "Node.js 24+ required." >&2; exit 1; }
NPM_MAJOR="$(npm --version | cut -d. -f1)"
if [[ "$NPM_MAJOR" -lt 12 ]]; then echo "npm 12+ required." >&2; exit 1; fi

npm install
npm install-scripts approve esbuild
npm install-scripts approve @tailwindcss/oxide
npm rebuild esbuild @tailwindcss/oxide
npm ls --depth=0
npm run build
npx cap sync android
cd android
chmod +x ./gradlew
LDT_KEYSTORE_PATH="$LDT_KEYSTORE_PATH" \
LDT_KEYSTORE_PASSWORD="$LDT_KEYSTORE_PASSWORD" \
LDT_KEY_ALIAS="$LDT_KEY_ALIAS" \
LDT_KEY_PASSWORD="$LDT_KEY_PASSWORD" \
./gradlew assembleRelease
mkdir -p "$ROOT/release"
cp app/build/outputs/apk/release/app-release.apk "$ROOT/release/LE_DUONG_TREKKING_3.1.1-release.apk"
echo "Signed APK: $ROOT/release/LE_DUONG_TREKKING_3.1.1-release.apk"
