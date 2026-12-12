#!/usr/bin/env node

import { execFileSync, spawnSync } from "node:child_process"
import { chmodSync, copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import process from "node:process"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const entry = join(root, "backend", "dist", "src", "index.js")
const isWindows = process.platform === "win32"

function detectTriple() {
  const arg = process.argv.find((a) => a.startsWith("--target="))?.split("=")[1]
  if (arg) return arg
  if (process.env.TAURI_ENV_TARGET_TRIPLE) return process.env.TAURI_ENV_TARGET_TRIPLE
  try {
    const out = execFileSync("rustc", ["-vV"], { encoding: "utf8" })
    const host = out.match(/^host: (.+)$/m)?.[1]
    if (host) return host.trim()
  } catch { }
  const arch = process.arch === "arm64" ? "aarch64" : "x86_64"
  if (process.platform === "darwin") return `${arch}-apple-darwin`
  if (isWindows) return `${arch}-pc-windows-msvc`
  return `${arch}-unknown-linux-gnu`
}

function runBackendBuild() {
  const candidates = isWindows ? ["pnpm.cmd", "npm.cmd"] : ["pnpm", "npm"]
  for (const bin of candidates) {
    const result = spawnSync(bin, ["run", "backend:build"], { cwd: root, stdio: "inherit", shell: isWindows })
    if (result.status === 0) return
    console.log(`[sidecar] ${bin} run backend:build falló; probando el siguiente gestor…`)
  }
  throw new Error("No se pudo compilar el backend con pnpm ni con npm (backend:build)")
}

console.log("[sidecar] compilando backend TypeScript…")
runBackendBuild()
if (!existsSync(entry)) throw new Error(`No existe ${entry} tras compilar`)

const triple = detectTriple()
const outDir = join(root, "src-tauri", "binaries")
mkdirSync(outDir, { recursive: true })
const out = join(outDir, `medfex-backend-${triple}${isWindows ? ".exe" : ""}`)
console.log(`[sidecar] objetivo: ${out}`)

const mode = process.argv.find((a) => a.startsWith("--mode="))?.split("=")[1] ?? "node-copy"

function writeNodeCopy() {
  copyFileSync(process.execPath, out)
  try { chmodSync(out, 0o755) } catch { }
  console.log("[sidecar] listo (node-copy: binario Node como sidecar).")
}

if (mode === "node-copy") {
  writeNodeCopy()
  process.exit(0)
}

if (mode === "wrapper") {
  if (isWindows) throw new Error("El modo wrapper no está disponible en Windows; usa --mode=node-copy")
  const wrapper = `#!/bin/sh
DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
for CANDIDATE in "$MEDFEX_BACKEND_ENTRY" "$DIR/../Resources/backend/dist/src/index.js" "$DIR/backend/dist/src/index.js" "$DIR/resources/backend/dist/src/index.js" "$DIR/../../backend/dist/src/index.js" "$DIR/../../../backend/dist/src/index.js"; do
  if [ -n "$CANDIDATE" ] && [ -f "$CANDIDATE" ]; then exec node "$CANDIDATE" "$@"; fi
done
echo "medfex-backend: no se encuentra backend/dist/src/index.js (¿compilaste con pnpm run backend:build?)" >&2
exit 1
`
  writeFileSync(out, wrapper, { mode: 0o755 })
  chmodSync(out, 0o755)
  console.log("[sidecar] listo (wrapper node).")
  process.exit(0)
}

if (mode === "bun") {
  const bun = spawnSync(isWindows ? "bun.exe" : "bun", ["--version"], { encoding: "utf8" })
  if (bun.status === 0) {
    console.log("[sidecar] intentando bun build --compile…")
    const built = spawnSync(isWindows ? "bun.exe" : "bun", ["build", entry, "--compile", `--outfile=${out}`], { cwd: root, stdio: "pipe" })
    if (built.status === 0) {
      console.log("[sidecar] listo (binario bun único).")
      process.exit(0)
    }
    console.log("[sidecar] bun --compile no pudo empaquetar el SDK; usando node-copy.")
  } else {
    console.log("[sidecar] bun no está disponible; usando node-copy.")
  }
  writeNodeCopy()
  process.exit(0)
}

throw new Error(`Modo de sidecar desconocido: ${mode} (usa node-copy, bun o wrapper)`)
