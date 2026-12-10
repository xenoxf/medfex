/**
 * Smoke E2E del transporte IPC (el que usa la app empaquetada): lanza el
 * worker compilado como hijo con stdin/stdout por tubería —exactamente lo
 * que hace Rust— y ejerce frames NDJSON hasta cerrar stdin (EOF -> apagado).
 * Sin HTTP, sin puerto, sin token.
 *
 * Uso: npm run backend:build && npm run backend:smoke:ipc
 */
import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { createInterface } from "node:readline"
import { fileURLToPath } from "node:url"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..")
const entry = join(root, "backend", "dist", "src", "index.js")
if (!existsSync(entry)) {
  console.error("SMOKE IPC FAIL: falta backend/dist — corre primero `npm run backend:build`")
  process.exit(1)
}

const dataDir = mkdtempSync(join(tmpdir(), "medfex-smoke-ipc-"))
const workspace = mkdtempSync(join(tmpdir(), "medfex-ws-ipc-"))

async function main() {
  const child = spawn(process.execPath, [entry], {
    cwd: root,
    env: {
      ...process.env,
      MEDFEX_TRANSPORT: "ipc",
      MEDFEX_DATA_DIR: dataDir,
      MEDFEX_TEMPLATE_DIR: join(root, ".opencode"),
      MEDFEX_BACKEND_PORT: "", // debe ser irrelevante en IPC
      MEDFEX_BACKEND_TOKEN: "", // idem: no hay token en el camino IPC
    },
    stdio: ["pipe", "pipe", "inherit"],
  })

  const pending = new Map<number, (f: any) => void>()
  const events: any[] = []
  let nextId = 1
  let ready: any = null
  const rl = createInterface({ input: child.stdout! })
  rl.on("line", (line) => {
    const frame = JSON.parse(line)
    if (frame.ready) ready = frame.ready
    else if (frame.event) events.push(frame.event)
    else if (typeof frame.id === "number") pending.get(frame.id)?.(frame)
  })

  const call = (method: string, path: string, body?: unknown) =>
    new Promise<any>((resolveCall, rejectCall) => {
      const id = nextId++
      const timer = setTimeout(() => rejectCall(new Error(`timeout esperando ${method} ${path}`)), 120_000)
      pending.set(id, (frame) => {
        clearTimeout(timer)
        if (frame.status >= 400) rejectCall(new Error(`${method} ${path} -> ${frame.status}: ${JSON.stringify(frame.payload)}`))
        else resolveCall(frame.payload)
      })
      child.stdin!.write(`${JSON.stringify({ id, method, path, body: body ?? null })}\n`)
    })

  // Esperar al frame ready (primer mensaje por stdout).
  for (let i = 0; i < 200 && !ready; i++) await new Promise((r) => setTimeout(r, 100))
  if (!ready) throw new Error("el worker no envió el frame {ready} por stdout")
  console.log("ready IPC:", ready)

  console.log("health:", await call("GET", "/health"))
  const info = await call("GET", "/api/server/info")
  console.log("server.info.version:", info.version ?? "(sin version)")

  const session = await call("POST", "/api/sessions", { directory: workspace, title: "smoke-ipc", agent: "build" })
  console.log("session creada:", session.id)
  const synthetic = await call("POST", `/api/sessions/${session.id}/synthetic`, { text: "smoke ipc synthetic (sin modelo)", description: "smoke" })
  console.log("synthetic:", synthetic?.id ?? "ok")
  const messages = await call("GET", `/api/sessions/${session.id}/messages?limit=5`)
  console.log("messages:", Array.isArray(messages) ? messages.length : JSON.stringify(messages).slice(0, 200))

  // Apagado por EOF: al cerrar stdin el worker debe salir solo (sin kill).
  child.stdin!.end()
  const exitCode = await new Promise<number | null>((res) => child.once("exit", (code) => res(code)))
  console.log("worker salió al cerrar stdin con código:", exitCode, "| eventos recibidos por IPC:", events.length)
  if (exitCode !== 0) throw new Error(`el worker salió con código ${exitCode} (esperado 0)`)

  console.log("SMOKE IPC OK")
}

main()
  .catch((err) => {
    console.error("SMOKE IPC FAIL:", err instanceof Error ? err.message : err)
    process.exitCode = 1
  })
  .finally(() => {
    rmSync(dataDir, { recursive: true, force: true })
    rmSync(workspace, { recursive: true, force: true })
  })
