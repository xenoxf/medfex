#!/usr/bin/env bash
set -euo pipefail

BUNDLE_DIR="${1:?uso: smoke-macos.sh <bundle-dir> <version-esperada>}"
EXPECTED_VERSION="${2:?uso: smoke-macos.sh <bundle-dir> <version-esperada>}"
MOUNT_POINT="$(mktemp -d)"

fail() {
  echo "[smoke-macos] FALLO: $*" >&2
  hdiutil detach "$MOUNT_POINT" -force >/dev/null 2>&1 || true
  exit 1
}

DMG="$(find "$BUNDLE_DIR/dmg" -name '*.dmg' -type f | head -n 1)"
[ -n "$DMG" ] || fail "no se generó ningún .dmg en $BUNDLE_DIR/dmg"
echo "[smoke-macos] dmg: $DMG"

hdiutil attach -readonly -nobrowse -mountpoint "$MOUNT_POINT" "$DMG" >/dev/null
APP_PATH="$(find "$MOUNT_POINT" -maxdepth 1 -name '*.app' | head -n 1)"
[ -n "$APP_PATH" ] || fail "el dmg no contiene ningún .app"
echo "[smoke-macos] app: $APP_PATH"

PLIST="$APP_PATH/Contents/Info.plist"
BUNDLE_ID="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$PLIST")"
BUNDLE_VERSION="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$PLIST")"
EXEC_NAME="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$PLIST")"
echo "[smoke-macos] identifier=$BUNDLE_ID version=$BUNDLE_VERSION executable=$EXEC_NAME"
[ "$BUNDLE_VERSION" = "$EXPECTED_VERSION" ] || fail "versión del bundle $BUNDLE_VERSION != esperada $EXPECTED_VERSION"
case "$BUNDLE_ID" in
  *.*) ;;
  *) fail "el bundle identifier no parece reverse-DNS: $BUNDLE_ID" ;;
esac
[ -x "$APP_PATH/Contents/MacOS/$EXEC_NAME" ] || fail "no existe el ejecutable del bundle en Contents/MacOS/$EXEC_NAME"
[ -f "$APP_PATH/Contents/Resources/backend/dist/src/index.js" ] || fail "faltan los recursos del worker (backend/dist) en el bundle"
ls "$APP_PATH/Contents/Resources" | head -n 20

codesign -dvv "$APP_PATH" 2>&1 | head -n 20 || true

echo "[smoke-macos] lanzando la app instalada desde el dmg…"
open -n "$APP_PATH"
sleep 12
if ! pgrep -x "$EXEC_NAME" >/dev/null 2>&1 && ! pgrep -f "$APP_PATH" >/dev/null 2>&1; then
  fail "la app no seguía en ejecución 12s después de abrirla desde el dmg"
fi
echo "[smoke-macos] la app sigue en ejecución tras 12s (arranque estable)"
osascript -e 'tell application "Medfex" to quit' >/dev/null 2>&1 || true
sleep 3
killall "$EXEC_NAME" >/dev/null 2>&1 || true
hdiutil detach "$MOUNT_POINT" -force >/dev/null 2>&1 || true
rmdir "$MOUNT_POINT" 2>/dev/null || true

echo "[smoke-macos] OK: dmg monta, metadatos correctos, recursos presentes y la app arranca sin crashear"
