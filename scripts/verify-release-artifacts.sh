#!/usr/bin/env bash
set -euo pipefail

ARTIFACTS_DIR="${1:?uso: verify-release-artifacts.sh <dir-artefactos> <version> <dir-salida>}"
EXPECTED_VERSION="${2:?uso: verify-release-artifacts.sh <dir-artefactos> <version> <dir-salida>}"
OUT_DIR="${3:?uso: verify-release-artifacts.sh <dir-artefactos> <version> <dir-salida>}"

fail() {
  echo "[verify-release] FALLO: $*" >&2
  exit 1
}

mkdir -p "$OUT_DIR"
rm -f "$OUT_DIR"/*

collect() {
  local label="$1"
  local pattern="$2"
  local found
  found="$(find "$ARTIFACTS_DIR" -type f -name "$pattern" ! -name 'SHA256SUMS.txt')"
  [ -n "$found" ] || fail "falta el artefacto de $label (patrón $pattern)"
  echo "$found" | while IFS= read -r file; do
    local base
    base="$(basename "$file")"
    case "$base" in
      *"$EXPECTED_VERSION"*) ;;
      *) fail "el artefacto de $label no lleva la versión $EXPECTED_VERSION: $base" ;;
    esac
    local size
    size="$(stat -c %s "$file")"
    [ "$size" -gt 100000 ] || fail "el artefacto de $label parece vacío o truncado ($size bytes): $base"
    cp "$file" "$OUT_DIR/$base"
    echo "[verify-release] OK $label: $base ($size bytes)"
    if [ -e "$OUT_DIR/$base" ] && [ ! -f "$OUT_DIR/$base" ]; then
      fail "colisión al copiar $base"
    fi
  done
}

magic_of() {
  head -c 8 "$1" | od -An -tx1 | tr -d ' \n'
}

check_magic() {
  local file="$1"
  local expected="$2"
  local label="$3"
  local magic
  magic="$(magic_of "$file")"
  case "$magic" in
    "$expected"*) echo "[verify-release] magia OK $label: $magic" ;;
    *)
      case "$label" in
        dmg)
          local tail_magic
          tail_magic="$(tail -c 512 "$file" | head -c 4)"
          if [ "$tail_magic" = "koly" ]; then
            echo "[verify-release] magia OK dmg (trailer koly)"
            return
          fi
          ;;
      esac
      fail "magia inesperada en $label ($file): cabecera $magic, se esperaba $expected"
      ;;
  esac
}

collect "windows-nsis" "*-setup.exe"
collect "windows-msi" "*.msi"
collect "macos-dmg" "*.dmg"
collect "macos-app" "*.app.tar.gz"
collect "linux-deb" "*.deb"
collect "linux-rpm" "*.rpm"
collect "linux-appimage" "*.AppImage"

for file in "$OUT_DIR"/*; do
  name="$(basename "$file")"
  case "$name" in
    *-setup.exe) check_magic "$file" "4d5a" "nsis" ;;
    *.msi) check_magic "$file" "d0cf11e0" "msi" ;;
    *.dmg) check_magic "$file" "x" "dmg" ;;
    *.deb)
      head -c 8 "$file" > "$OUT_DIR/.magic-tmp"
      grep -q '^!<arch>' "$OUT_DIR/.magic-tmp" || fail "magia inesperada en deb: $name"
      rm -f "$OUT_DIR/.magic-tmp"
      echo "[verify-release] magia OK deb: $name"
      ;;
    *.rpm) check_magic "$file" "edabeedb" "rpm" ;;
    *.AppImage)
      local_magic="$(head -c 10 "$file" | od -An -tx1 | tr -d ' \n')"
      case "$local_magic" in
        7f454c46????????4149) echo "[verify-release] magia OK AppImage (ELF+AI): $name" ;;
        *) fail "magia inesperada en AppImage: cabecera $local_magic ($name)" ;;
      esac
      ;;
    *.app.tar.gz) check_magic "$file" "1f8b" "app-tar-gz" ;;
  esac
done

( cd "$OUT_DIR" && sha256sum -- * > SHA256SUMS.txt.tmp && mv SHA256SUMS.txt.tmp SHA256SUMS.txt && cat SHA256SUMS.txt )
echo "[verify-release] OK: los 7 artefactos esperados están presentes, no vacíos, con magia válida y SHA256SUMS.txt generado"
ls -lh "$OUT_DIR"
