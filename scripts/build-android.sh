#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
ANDROID_DIR="$ROOT_DIR/android"
WEB_ASSETS_DIR="$ANDROID_DIR/app/src/main/assets/web"
APP_ID="ai.hermes.mobile.next"

BUILD_TYPE="Debug"
DO_INSTALL=0
for arg in "$@"; do
  case "$arg" in
    --release) BUILD_TYPE="Release" ;;
    --install) DO_INSTALL=1 ;;
  esac
done

# 1. Resolve JDK 17 (required by AGP 8.x + Gradle 8.14)
if [[ -z "${JAVA_HOME:-}" ]] || [[ ! -x "${JAVA_HOME}/bin/javac" ]]; then
  if [[ -d "/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home" ]]; then
    export JAVA_HOME="/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home"
  elif command -v /usr/libexec/java_home >/dev/null 2>&1; then
    export JAVA_HOME="$(/usr/libexec/java_home -v 17 2>/dev/null || /usr/libexec/java_home)"
  fi
fi
export PATH="$JAVA_HOME/bin:$PATH"

# 2. Resolve Android SDK
if [[ -z "${ANDROID_HOME:-}" ]] || [[ ! -d "${ANDROID_HOME}" ]]; then
  for candidate in \
    "/opt/homebrew/share/android-commandlinetools" \
    "$HOME/Library/Android/sdk" \
    "$HOME/Android/Sdk"; do
    if [[ -d "$candidate/platforms" ]]; then
      export ANDROID_HOME="$candidate"
      break
    fi
  done
fi

if [[ -z "${ANDROID_HOME:-}" ]]; then
  echo "❌ 未找到 Android SDK，请设置 ANDROID_HOME" >&2
  exit 1
fi
export ANDROID_SDK_ROOT="$ANDROID_HOME"

echo "sdk.dir=$ANDROID_HOME" > "$ANDROID_DIR/local.properties"

echo "▶ [1/3] 构建移动端 Web 资源 (VITE_BASE_PATH=/, WebView Chrome 90+ 兼容) ..."
cd "$ROOT_DIR"
pnpm exec tsc -b --noEmit
rm -rf "$WEB_ASSETS_DIR"
mkdir -p "$WEB_ASSETS_DIR"
VITE_BASE_PATH=/ VITE_WEBVIEW_COMPAT=1 pnpm exec vite build --outDir "$WEB_ASSETS_DIR" --emptyOutDir

echo "▶ [2/3] 编译 Android APK ($BUILD_TYPE) ..."
cd "$ANDROID_DIR"
if [[ -x "./gradlew" ]]; then
  GRADLE_CMD="./gradlew"
else
  CACHED_GRADLE="$(find "$HOME/.gradle/wrapper/dists" -maxdepth 4 -path "*gradle-8*/bin/gradle" 2>/dev/null | head -n 1 || true)"
  if [[ -n "$CACHED_GRADLE" ]]; then
    GRADLE_CMD="$CACHED_GRADLE"
  else
    GRADLE_CMD="gradle"
  fi
fi

"$GRADLE_CMD" "assemble${BUILD_TYPE}" --no-daemon

LOWER_TYPE="$(echo "$BUILD_TYPE" | tr '[:upper:]' '[:lower:]')"
APK_SRC="$ANDROID_DIR/app/build/outputs/apk/${LOWER_TYPE}/app-${LOWER_TYPE}.apk"
if [[ "$BUILD_TYPE" == "Release" && ! -f "$APK_SRC" ]]; then
  APK_SRC="$ANDROID_DIR/app/build/outputs/apk/release/app-release-unsigned.apk"
fi
APK_OUT="$ANDROID_DIR/HermesMobile-${LOWER_TYPE}.apk"
cp "$APK_SRC" "$APK_OUT"

echo "✅ APK 已生成: $APK_OUT ($(du -h "$APK_OUT" | awk '{print $1}'))"

if [[ "$DO_INSTALL" -eq 1 ]]; then
  echo "▶ [3/3] 安装到 Android 设备 / MuMu 模拟器 ..."
  # Auto-discover & connect MuMuPlayer Mac ADB ports (reads vm.json + checks 16384/16385/5555)
  MUMU_PORTS=()
  for cfg in "$HOME/Library/Application Support/com.netease.mumu.nemux/bundles/"*/setting/vm.json; do
    if [[ -f "$cfg" ]]; then
      p="$(grep -oE '"adbPort"[[:space:]]*:[[:space:]]*[0-9]+' "$cfg" | grep -oE '[0-9]+' | head -n 1 || true)"
      [[ -n "$p" ]] && MUMU_PORTS+=("$p")
    fi
  done
  MUMU_PORTS+=(16384 16385 5555)
  if ! adb devices | awk 'NR>1 && $2=="device"{found=1} END{exit !found}'; then
    for p in "${MUMU_PORTS[@]}"; do
      if nc -z -w 1 127.0.0.1 "$p" 2>/dev/null; then
        adb connect "127.0.0.1:${p}" && break || true
      fi
    done
  fi
  adb devices -l
  TARGET_DEV="$(adb devices | awk 'NR>1 && $2=="device"{print $1; exit}')"
  if [[ -z "$TARGET_DEV" ]]; then
    echo "❌ 未检测到在线 Android 设备或 MuMu 模拟器" >&2
    exit 1
  fi
  adb -s "$TARGET_DEV" install -r "$APK_OUT"
  adb -s "$TARGET_DEV" shell am force-stop "${APP_ID}" || true
  adb -s "$TARGET_DEV" shell am start -n "${APP_ID}/.MainActivity"
  echo "✅ 已安装并启动 ${APP_ID} ($TARGET_DEV)"
fi
