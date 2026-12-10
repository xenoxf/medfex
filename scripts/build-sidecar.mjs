#!/usr/bin/env node
/**
 * Construye el binario worker `medfex-backend-<target-triple>` que Rust lanza
 * internamente y con el que habla por IPC (tuberías stdin/stdout, NDJSON).
 * No es un servidor: no escucha en ningún puerto (ver backend/src/transport/IpcServer.ts).
 *
 * Orden de intentos:
 *  1. Bun `--compile` (binario único con todo el backend TS + SDK). Hoy BLOQUEADO
 *     sin resolver: el SDK referencia dependencias opcionales no instaladas
 *     (`@anthropic-ai/claude-agent-sdk`) que bun no puede bundlear; si en tu
 *     entorno sí compila y arranca, úsalo y no necesitas recursos de Node.
 *  2. Fallback dev (Unix): wrapper que ejecuta `node backend/dist/src/index.js`.
 *
 * Modo producción recomendado `--mode=node-copy`: el binario de Node ES el
 * worker (Rust le pasa el entry JS por argv) y viaja dentro del bundle de la
 * app junto a `backend/dist` + `node_modules` como recursos de Tauri.
 * El usuario ve un único instalable/ejecutable; el worker vive dentro.
 *
 * Uso: npm run worker:build [-- --mode=node-copy] [--target x86_64-unknown-linux-gnu]
 * En Windows el fallback wrapper no aplica: usa node-copy o un Node SEA.
 */
import { execFileSync, spawnSync } from "node:child_process"
import { chmodSync, copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import process from "node:process"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const entry = join(root, "backend", "dist", "src", "index.js")

function detectTriple() {
  const arg = process.argv.find((a) => a.startsWith("--target="))?.split("=")[1]
  if (arg) return arg
  if (process.env.TAURI_ENV_TARGET_TRIPLE) return process.env.TAURI_ENV_TARGET_TRIPLE
  try {
    const out = execFileSync("rustc", ["-vV"], { encoding: "utf8" })
    const host = out.match(/^host: (.+)$/m)?.[1]
    if (host) return host.trim()
  } catch { /* sin rustc: adivinar por plataforma */ }
  const arch = process.arch === "arm64" ? "aarch64" : "x86_64"
  if (process.platform === "darwin") return `${arch}-apple-darwin`
  if (process.platform === "win32") return `${arch}-pc-windows-msvc`
  return `${arch}-unknown-linux-gnu`
}

console.log("[sidecar] compilando backend TypeScript…")
execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", ["run", "backend:build"], { cwd: root, stdio: "inherit" })
if (!existsSync(entry)) throw new Error(`No existe ${entry} tras compilar`)

const triple = detectTriple()
const outDir = join(root, "src-tauri", "binaries")
mkdirSync(outDir, { recursive: true })
const out = join(outDir, `medfex-backend-${triple}${process.platform === "win32" ? ".exe" : ""}`)
console.log(`[sidecar] objetivo: ${out}`)

// Modo node-copy: el propio binario de Node ES el sidecar (Tauri le pasa el entry por argv/env).
// Así el usuario final no necesita Node en PATH; requiere backend/dist + node_modules como recursos.
const mode = process.argv.find((a) => a.startsWith("--mode="))?.split("=")[1]
if (mode === "node-copy") {
  copyFileSync(process.execPath, out)
  try { chmodSync(out, 0o755) } catch { /* windows */ }
  console.log("[sidecar] listo (node-copy: binario Node como sidecar).")
  process.exit(0)
}

let bunOk = false
const bun = spawnSync(process.platform === "win32" ? "bun.exe" : "bun", ["--version"], { encoding: "utf8" })
if (bun.status === 0) {
  console.log("[sidecar] intentando bun build --compile…")
  const built = spawnSync("bun", ["build", entry, "--compile", `--outfile=${out}`], { cwd: root, stdio: "pipe" })
  if (built.status === 0) {
    bunOk = true
    console.log("[sidecar] listo (binario bun único).")
  } else {
    // El SDK trae requires dinámicos/dependencias opcionales que bun --compile no resuelve siempre: se cae al wrapper.
    console.log("[sidecar] bun --compile no pudo empaquetar el SDK; usando wrapper con node.")
  }
}
if (!bunOk && process.platform !== "win32") {
  // Wrapper: resuelve backend/dist/src/index.js tanto en dev (repo) como en el bundle de Tauri
  // (resources: ../backend/dist + ../node_modules junto a la app). Requiere Node >=20 en PATH.
  const wrapper = `#!/bin/sh
DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
for CANDIDATE in "$MEDFEX_BACKEND_ENTRY" "$DIR/../Resources/backend/dist/src/index.js" "$DIR/backend/dist/src/index.js" "$DIR/resources/backend/dist/src/index.js" "$DIR/../../backend/dist/src/index.js" "$DIR/../../../backend/dist/src/index.js"; do
  if [ -n "$CANDIDATE" ] && [ -f "$CANDIDATE" ]; then exec node "$CANDIDATE" "$@"; fi
done
echo "medfex-backend: no se encuentra backend/dist/src/index.js (¿compilaste con npm run backend:build?)" >&2
exit 1
`
  writeFileSync(out, wrapper, { mode: 0o755 })
  chmodSync(out, 0o755)
  console.log("[sidecar] listo (wrapper node).")
} else if (!bunOk) {
  throw new Error("En Windows necesitas que bun --compile funcione o un Node SEA; revisa la salida de arriba.")
}
