#!/usr/bin/env bash
set -euo pipefail

MODEL_SIZE="small"
USE_FASTER_WHISPER=0
for arg in "$@"; do
  case "$arg" in
    --model=*) MODEL_SIZE="${arg#--model=}" ;;
    --faster-whisper) USE_FASTER_WHISPER=1 ;;
    *) echo "Opción no reconocida: $arg (usa --model=tiny|base|small o --faster-whisper)"; exit 1 ;;
  esac
done
case "$MODEL_SIZE" in
  tiny|base|small|medium|large-v3) ;;
  *) echo "Modelo no válido: $MODEL_SIZE (tiny|base|small|medium|large-v3)"; exit 1 ;;
esac

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA_DIR="${MEDFEX_DATA_DIR:-$HOME/.local/share/medfex}"
STT_DIR="${MEDFEX_STT_DIR:-$DATA_DIR/stt}"
mkdir -p "$STT_DIR/models" "$STT_DIR/bin"

for tool in git cmake curl; do
  command -v "$tool" >/dev/null 2>&1 || { echo "Falta $tool en PATH; instálalo y vuelve a ejecutar."; exit 1; }
done

if [ "$USE_FASTER_WHISPER" = "1" ]; then
  PYTHON_BIN=""
  for candidate in python3.12 python3.11 python3.10 python3; do
    if command -v "$candidate" >/dev/null 2>&1; then PYTHON_BIN="$(command -v "$candidate")"; break; fi
  done
  [ -n "$PYTHON_BIN" ] || { echo "No se encontró Python 3.10+; instálalo y vuelve a ejecutar."; exit 1; }
  echo "[stt] creando entorno Python en $STT_DIR/venv con $PYTHON_BIN"
  if ! "$PYTHON_BIN" -m venv "$STT_DIR/venv"; then
    echo "[stt] no se pudo crear el venv (en Debian/Ubuntu suele faltar el paquete del sistema)."
    echo "[stt] Instala el soporte de venv de tu Python y repite, por ejemplo: sudo apt install python3-venv"
    exit 1
  fi
  "$STT_DIR/venv/bin/python" -m pip install --upgrade pip
  "$STT_DIR/venv/bin/python" -m pip install faster-whisper silero-vad
  cp "$ROOT/backend/stt/medfex_stt.py" "$STT_DIR/medfex_stt.py"
  echo "[stt] listo. Arranca la app con:"
  echo "  MEDFEX_STT_ENGINE=faster-whisper MEDFEX_STT_PYTHON=$STT_DIR/venv/bin/python MEDFEX_STT_MODEL=$MODEL_SIZE"
  exit 0
fi

SRC_DIR="$STT_DIR/src/whisper.cpp"
if [ -d "$SRC_DIR/.git" ]; then
  git -C "$SRC_DIR" pull --ff-only
else
  mkdir -p "$(dirname "$SRC_DIR")"
  git clone --depth 1 https://github.com/ggml-org/whisper.cpp.git "$SRC_DIR"
fi

echo "[stt] compilando whisper.cpp (esto puede tardar unos minutos)…"
cmake -S "$SRC_DIR" -B "$SRC_DIR/build" -DCMAKE_BUILD_TYPE=Release -DWHISPER_BUILD_TESTS=OFF >/dev/null
cmake --build "$SRC_DIR/build" -j2 --target whisper-cli
cp "$SRC_DIR/build/bin/whisper-cli" "$STT_DIR/bin/whisper-cli"
cp "$SRC_DIR/build/bin/"libwhisper* "$SRC_DIR/build/bin/"libggml* "$STT_DIR/bin/" 2>/dev/null || true
chmod +x "$STT_DIR/bin/whisper-cli"

MODEL_PATH="$STT_DIR/models/ggml-$MODEL_SIZE.bin"
if [ ! -f "$MODEL_PATH" ]; then
  echo "[stt] descargando modelo ggml-$MODEL_SIZE.bin…"
  curl -L -o "$MODEL_PATH" "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-$MODEL_SIZE.bin"
fi

echo "[stt] listo. Arranca la app con:"
echo "  MEDFEX_WHISPER_BIN=$STT_DIR/bin/whisper-cli MEDFEX_WHISPER_MODEL=$MODEL_PATH"
echo "[stt] el dictado usa Silero VAD si el Python de MEDFEX_STT_PYTHON tiene silero-vad; sin él recorta por energía."
