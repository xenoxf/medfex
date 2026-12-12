#!/usr/bin/env node

import { spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import process from "node:process"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const stage = join(root, ".bundle-stage")
const isWindows = process.platform === "win32"
const backendDist = join(root, "backend", "dist")
const backendEntry = join(backendDist, "src", "index.js")

function runNodeScript(scriptPath, args) {
  const result = spawnSync(process.execPath, [scriptPath, ...args], { cwd: root, stdio: "inherit" })
  if (result.status !== 0) throw new Error(`falló ejecutar ${scriptPath} (código ${result.status})`)
}

if (!existsSync(backendEntry)) {
  console.log("[bundle] backend/dist no existe; compilando el backend…")
  runNodeScript(join(root, "node_modules", "typescript", "bin", "tsc"), ["-p", "backend/tsconfig.json"])
  runNodeScript(join(root, "scripts", "copy-stt-assets.mjs"), [])
}
if (!existsSync(backendEntry)) throw new Error(`No existe ${backendEntry} tras compilar el backend`)

const rootPkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
const workerDeps = {
  "@opencode/plugin": rootPkg.dependencies["@opencode/plugin"],
  "@opencode/sdk": rootPkg.dependencies["@opencode/sdk"],
}
for (const [name, version] of Object.entries(workerDeps)) {
  if (!version) throw new Error(`package.json raíz no declara ${name}; no puedo fijar la versión del worker`)
}

console.log(`[bundle] preparando staging en ${stage}…`)
rmSync(stage, { recursive: true, force: true })
mkdirSync(join(stage, "backend"), { recursive: true })
cpSync(backendDist, join(stage, "backend", "dist"), { recursive: true, dereference: true })
cpSync(join(root, ".opencode"), join(stage, ".opencode"), { recursive: true, dereference: true })
writeFileSync(
  join(stage, "package.json"),
  `${JSON.stringify({ name: "medfex-worker", private: true, version: rootPkg.version ?? "0.1.0", dependencies: workerDeps }, null, 2)}\n`,
)

const npmBin = isWindows ? "npm.cmd" : "npm"
console.log(`[bundle] instalando dependencias del worker (${Object.keys(workerDeps).join(", ")}) con npm…`)
const install = spawnSync(npmBin, ["install", "--omit=dev", "--no-audit", "--no-fund", "--prefix", stage], {
  cwd: root,
  stdio: "inherit",
  shell: isWindows,
})
if (install.status !== 0) throw new Error(`npm install del worker falló (código ${install.status})`)

const sdkPkg = join(stage, "node_modules", "@opencode", "sdk", "package.json")
if (!existsSync(sdkPkg)) throw new Error(`El staging no contiene @opencode/sdk en ${sdkPkg}`)

function esElfQueRompeLinuxdeploy(nombre) {
  return (nombre.startsWith("librust_pty") && nombre.includes("musl") && nombre.endsWith(".so")) || nombre === "librust_pty_arm64.so"
}

function podarStage(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const ruta = join(dir, entry.name)
    if (entry.isDirectory()) podarStage(ruta)
    else if (entry.isFile() && esElfQueRompeLinuxdeploy(entry.name)) {
      console.log(`[bundle] podando ${ruta} (linuxdeploy muere con su ldd)`)
      rmSync(ruta)
    }
  }
}

podarStage(join(stage, "node_modules"))
console.log("[bundle] staging listo: backend/dist + .opencode + node_modules plano (sin symlinks de pnpm)")
