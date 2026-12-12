#!/usr/bin/env bash
set -euo pipefail

BUNDLE_DIR="${1:?uso: smoke-linux.sh <bundle-dir> <version-esperada>}"
EXPECTED_VERSION="${2:?uso: smoke-linux.sh <bundle-dir> <version-esperada>}"
TMP_ROOT="$(mktemp -d)"
trap 'rm -rf "$TMP_ROOT"' EXIT

fail() {
  echo "[smoke-linux] FALLO: $*" >&2
  exit 1
}

launch_and_check() {
  local binary="$1"
  local label="$2"
  local log_file="$TMP_ROOT/$label.log"
  [ -x "$binary" ] || fail "binario no ejecutable en $label: $binary"
  if ldd "$binary" 2>/dev/null | grep -q "not found"; then
    ldd "$binary" >&2 || true
    fail "librerías compartidas sin resolver en $label ($binary)"
  fi
  echo "[smoke-linux] lanzando $label: $binary (cwd neutro: $TMP_ROOT)"
  set +e
  timeout --signal=TERM --kill-after=5s 14s xvfb-run -a bash -c 'cd "$1" && exec "$2"' _ "$TMP_ROOT" "$binary" >"$log_file" 2>&1
  local rc=$?
  set -e
  if grep -qiE "panic|segmentation fault|core dumped" "$log_file"; then
    cat "$log_file" >&2
    fail "la app crasheó al arrancar en $label"
  fi
  if [ "$rc" != "124" ]; then
    cat "$log_file" >&2 || true
    fail "la app salió antes de tiempo en $label (código $rc; 124 = seguía abierta al agotar el timeout)"
  fi
  if ! grep -q "frame ready enviado a Rust" "$log_file"; then
    cat "$log_file" >&2 || true
    fail "el worker IPC no arrancó desde el paquete $label (sin frame ready: la app abrió pero el backend no existe)"
  fi
  echo "[smoke-linux] $label se mantuvo abierto 14s (arranque estable); salida:"
  head -n 20 "$log_file" || true
  pkill -f "$(basename "$binary")" 2>/dev/null || true
}

find_binary() {
  local root_dir="$1"
  find "$root_dir" -type f -name "medfex" | head -n 1
}

DEB="$(find "$BUNDLE_DIR/deb" -maxdepth 1 -name '*.deb' -type f | head -n 1)"
RPM_FILE="$(find "$BUNDLE_DIR/rpm" -maxdepth 1 -name '*.rpm' -type f | head -n 1)"
APPIMAGE="$(find "$BUNDLE_DIR/appimage" -maxdepth 1 -name '*.AppImage' -type f | head -n 1)"
[ -n "$DEB" ] || fail "no se generó ningún .deb en $BUNDLE_DIR/deb"
[ -n "$RPM_FILE" ] || fail "no se generó ningún .rpm en $BUNDLE_DIR/rpm"
[ -n "$APPIMAGE" ] || fail "no se generó ningún .AppImage en $BUNDLE_DIR/appimage"
DEB="$(realpath "$DEB")"
RPM_FILE="$(realpath "$RPM_FILE")"
APPIMAGE="$(realpath "$APPIMAGE")"

echo "[smoke-linux] paquetes: deb=$DEB rpm=$RPM_FILE appimage=$APPIMAGE"

DEB_VERSION="$(dpkg-deb -f "$DEB" Version)"
[ "$DEB_VERSION" = "$EXPECTED_VERSION" ] || fail "versión del deb $DEB_VERSION != esperada $EXPECTED_VERSION"
mkdir -p "$TMP_ROOT/deb"
dpkg-deb -x "$DEB" "$TMP_ROOT/deb"
DEB_BIN="$(find_binary "$TMP_ROOT/deb")"
[ -n "$DEB_BIN" ] || fail "el deb no contiene el ejecutable medfex"
launch_and_check "$DEB_BIN" "deb"

RPM_VERSION="$(rpm -qp --queryformat '%{VERSION}' "$RPM_FILE")"
[ "$RPM_VERSION" = "$EXPECTED_VERSION" ] || fail "versión del rpm $RPM_VERSION != esperada $EXPECTED_VERSION"
mkdir -p "$TMP_ROOT/rpm"
( cd "$TMP_ROOT/rpm" && rpm2cpio "$RPM_FILE" | cpio -idm --quiet )
RPM_BIN="$(find_binary "$TMP_ROOT/rpm")"
[ -n "$RPM_BIN" ] || fail "el rpm no contiene el ejecutable medfex"
launch_and_check "$RPM_BIN" "rpm"

mkdir -p "$TMP_ROOT/appimage"
chmod +x "$APPIMAGE"
( cd "$TMP_ROOT/appimage" && "$APPIMAGE" --appimage-extract >/dev/null 2>&1 )
APPIMAGE_BIN="$(find_binary "$TMP_ROOT/appimage")"
[ -n "$APPIMAGE_BIN" ] || fail "el AppImage no contiene el ejecutable medfex"
if ldd "$APPIMAGE_BIN" 2>/dev/null | grep -q "not found"; then
  ldd "$APPIMAGE_BIN" >&2 || true
  fail "librerías compartidas sin resolver en el binario del AppImage ($APPIMAGE_BIN)"
fi
echo "[smoke-linux] lanzando el .AppImage tal cual (extract-and-run, como una persona usuaria): $APPIMAGE"
set +e
timeout --signal=TERM --kill-after=5s 14s xvfb-run -a bash -c 'cd "$1" && exec env APPIMAGE_EXTRACT_AND_RUN=1 "$2"' _ "$TMP_ROOT" "$APPIMAGE" >"$TMP_ROOT/appimage-file.log" 2>&1
APPIMAGE_RC=$?
set -e
if grep -qiE "panic|segmentation fault|core dumped" "$TMP_ROOT/appimage-file.log"; then
  cat "$TMP_ROOT/appimage-file.log" >&2
  fail "la app crasheó al arrancar desde el .AppImage"
fi
if [ "$APPIMAGE_RC" != "124" ]; then
  cat "$TMP_ROOT/appimage-file.log" >&2 || true
  fail "la app salió antes de tiempo desde el .AppImage (código $APPIMAGE_RC; 124 = seguía abierta al agotar el timeout)"
fi
if ! grep -q "frame ready enviado a Rust" "$TMP_ROOT/appimage-file.log"; then
  cat "$TMP_ROOT/appimage-file.log" >&2 || true
  fail "el worker IPC no arrancó desde el .AppImage (sin frame ready: la app abrió pero el backend no existe)"
fi
echo "[smoke-linux] el .AppImage se mantuvo abierto 14s (arranque estable vía AppRun); salida:"
head -n 20 "$TMP_ROOT/appimage-file.log" || true

echo "[smoke-linux] OK: deb, rpm y AppImage instalan/extraen, resuelven librerías y la app arranca sin crashear"
