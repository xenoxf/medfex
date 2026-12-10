#!/usr/bin/env node
/**
 * Construye el binario sidecar `medfex-backend-<target-triple>` que Tauri lanza como proceso hijo.
 *
 * Orden de intentos:
 *  1. Bun `--compile` (recomendado para producción: binario único con todo el backend TS + SDK).
 *  2. Fallback dev (Unix): wrapper que ejecuta `node backend/dist/src/index.js` (ruta absoluta del repo).
 *
 * Uso: npm run sidecar:build [-- --target x86_64-unknown-linux-gnu]
 * En Windows el fallback no aplica: instala Bun o usa un ejecutable SEA de Node.
 */
import { execFileSync, spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs"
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

const bun = spawnSync(process.platform === "win32" ? "bun.exe" : "bun", ["--version"], { encoding: "utf8" })
if (bun.status === 0) {
  console.log("[sidecar] usando bun build --compile…")
  const built = spawnSync("bun", ["build", entry, "--compile", `--outfile=${out}`], { cwd: root, stdio: "inherit" })
  if (built.status !== 0) throw new Error("bun build --compile falló")
  console.log("[sidecar] listo (binario bun).")
} else if (process.platform !== "win32") {
  console.log("[sidecar] bun no encontrado: wrapper dev con node (solo válido en esta máquina/repo).")
  writeFileSync(out, `#!/bin/sh\nexec node "${entry}" "$@"\n`, { mode: 0o755 })
  chmodSync(out, 0o755)
  console.log("[sidecar] listo (wrapper). Para producción instala Bun: https://bun.sh")
} else {
  throw new Error("En Windows necesitas Bun (https://bun.sh) para compilar el sidecar: bun build --compile")
}
