#!/usr/bin/env node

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
  } catch {  }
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

const mode = process.argv.find((a) => a.startsWith("--mode="))?.split("=")[1]
if (mode === "node-copy") {
  copyFileSync(process.execPath, out)
  try { chmodSync(out, 0o755) } catch { }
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
    console.log("[sidecar] bun --compile no pudo empaquetar el SDK; usando wrapper con node.")
  }
}
if (!bunOk && process.platform !== "win32") {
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
