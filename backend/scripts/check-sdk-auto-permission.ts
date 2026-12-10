/**
 * Verifica el auto-permiso a nivel SDK (@opencode/sdk + @opencode/plugin):
 * con el plugin de producción, el agente build convierte su regla
 * `read *.env` de "ask" a "allow" y permission.create resuelve "allow".
 * Uso: tsx backend/scripts/check-sdk-auto-permission.ts
 */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { OpenCode } from "@opencode/sdk"
import { createAutoPermissionPlugin } from "../src/services/opencode/AutoPermissionPlugin.js"

const dataDir = mkdtempSync(join(tmpdir(), "medfex-autoperm-"))
const ws = mkdtempSync(join(tmpdir(), "medfex-autoperm-ws-"))

async function main() {
  const host: any = await OpenCode.create({ database: { path: join(dataDir, "probe.db") } })
  await host.plugin(createAutoPermissionPlugin())
  try {
    const session = await host.sessions.create({ location: { directory: ws }, agent: "build" })
    let build: any
    let envRule: any
    for (let i = 0; i < 30 && envRule?.effect !== "allow"; i++) {
      await host.location.reload({ location: { directory: ws } })
      await new Promise((r) => setTimeout(r, 700))
      const agents = await host.agent.list({ location: { directory: ws } })
      build = (agents.data ?? []).find((a: any) => a.id === "build")
      envRule = (build?.permissions ?? []).find((p: any) => p.action === "read" && p.resource === "*.env")
    }
    console.log("build read *.env ->", envRule?.effect)
    const created = await host.permission.create({ sessionID: session.id, action: "read", resources: ["*.env"] })
    console.log("permission.create(read *.env) ->", created.effect)
    const ok = envRule?.effect === "allow" && created.effect === "allow"
    console.log(ok ? "AUTO-PERMISO SDK OK" : "AUTO-PERMISO SDK FALLA")
    if (!ok) process.exitCode = 2
  } finally {
    await host.close()
    rmSync(dataDir, { recursive: true, force: true })
    rmSync(ws, { recursive: true, force: true })
  }
}
main().catch((e) => { console.error("FAIL:", e); process.exit(1) })
