/**
 * Smoke test end-to-end (sin modelo real): levanta el backend en un puerto
 * efímero con dataDir temporal, crea una sesión, envía un prompt sintético
 * (no ejecuta modelo), lista mensajes/catálogos/estado MCP y apaga limpio.
 * Uso: npm run backend:smoke
 */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createContainer } from "../src/container.js"
import { ApiServer } from "../src/http/ApiServer.js"
import { opencodeRoutes } from "../src/routes/opencodeRoutes.js"
import { promotionRoutes } from "../src/routes/promotionRoutes.js"

const dataDir = mkdtempSync(join(tmpdir(), "medfex-smoke-"))
const workspace = mkdtempSync(join(tmpdir(), "medfex-ws-"))
const port = 47800 + Math.floor(Math.random() * 500)
const token = "smoke-token-0123456789abcdef0123456789abcdef"

async function main() {
  const container = createContainer({ dataDir, port, token, databasePath: join(dataDir, "smoke.db") })
  const api = new ApiServer(container.config, [...opencodeRoutes(container), ...promotionRoutes(container)], container.events)
  await api.start()
  await container.hosts.ensure()
  await container.events.start()
  console.log(`smoke: backend en ${api.url} (workspace ${workspace})`)

  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${api.url}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    })
    const json = (await res.json().catch(() => ({}))) as any
    if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${JSON.stringify(json)}`)
    return json
  }

  console.log("health:", await (await fetch(`${api.url}/health`)).json())
  const info = await call("GET", "/api/server/info")
  console.log("server.info:", info.version ?? info)

  const session = await call("POST", "/api/sessions", { directory: workspace, title: "smoke", agent: "build" })
  console.log("session creada:", session.id)
  const synthetic = await call("POST", `/api/sessions/${session.id}/synthetic`, { text: "smoke synthetic (sin modelo)", description: "smoke" })
  console.log("synthetic:", synthetic?.id ?? "ok")
  const messages = await call("GET", `/api/sessions/${session.id}/messages?limit=5`)
  console.log("messages:", Array.isArray(messages) ? messages.length : JSON.stringify(messages).slice(0, 200))
  console.log("agents:", (await call("GET", `/api/agents?directory=${encodeURIComponent(workspace)}`)).data?.length ?? "?")
  console.log("skills:", (await call("GET", `/api/skills?directory=${encodeURIComponent(workspace)}`)).data?.length ?? "?")
  console.log("mcp:", (await call("GET", `/api/mcp?directory=${encodeURIComponent(workspace)}`)).data?.map((m: any) => `${m.name}:${m.status?.type ?? m.status}`).join(", ") || "(sin MCPs)")
  console.log("permissions pendientes:", await call("GET", `/api/sessions/${session.id}/permissions`))

  await api.stop()
  await container.stop()
  console.log("SMOKE OK")
}

main()
  .catch((err) => {
    console.error("SMOKE FAIL:", err)
    process.exitCode = 1
  })
  .finally(() => {
    rmSync(dataDir, { recursive: true, force: true })
    rmSync(workspace, { recursive: true, force: true })
  })
