#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "Node.js 24+ và npm chưa được cài." >&2
  exit 1
fi
NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
NPM_MAJOR="$(npm --version | cut -d. -f1)"
if [[ "$NODE_MAJOR" -lt 24 ]]; then
  echo "Capacitor 9 yêu cầu Node.js 24+. Phiên bản hiện tại: $(node --version)" >&2
  exit 1
fi
if [[ "$NPM_MAJOR" -lt 12 ]]; then
  echo "Capacitor 9 yêu cầu npm 12+. Phiên bản hiện tại: $(npm --version)" >&2
  exit 1
fi
if [[ -z "${ANDROID_HOME:-}" && -z "${ANDROID_SDK_ROOT:-}" ]]; then
  echo "Chưa cấu hình ANDROID_HOME hoặc ANDROID_SDK_ROOT. Hãy cài Android SDK 37 trong Android Studio." >&2
  exit 2
fi

npm install
npm install-scripts approve esbuild
npm install-scripts approve @tailwindcss/oxide
npm rebuild esbuild @tailwindcss/oxide
npm ls --depth=0
npm run build
npx cap sync android
cd android
chmod +x ./gradlew
./gradlew assembleDebug
mkdir -p "$ROOT/release"
cp app/build/outputs/apk/debug/app-debug.apk "$ROOT/release/LE_DUONG_TREKKING_3.1.1-debug.apk"
echo "APK: $ROOT/release/LE_DUONG_TREKKING_3.1.1-debug.apk"
