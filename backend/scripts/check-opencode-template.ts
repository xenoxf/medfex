/**
 * Verifica que la plantilla .opencode llega a una campaña y que OpenCode la descubre:
 * crea una campaña (session real en su workspace) y lista agentes/skills/MCPs de ese Location.
 * Uso: npm run backend:build && tsx backend/scripts/check-opencode-template.ts
 */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createContainer } from "../src/container.js"

const dataDir = mkdtempSync(join(tmpdir(), "medfex-probe-"))
async function main() {
  const container = createContainer({ dataDir, databasePath: join(dataDir, "probe.db"), token: "probe" })
  try {
    await container.hosts.ensure()
    const campaign = await container.promotion.startCampaign({
      prompt: "quiero que promociones mi app (probe)",
      appName: "ProbeApp",
      appUrl: "https://example.com",
    })
    console.log("workspace:", campaign.workspaceDir)
    console.log("location.get:", JSON.stringify(await container.hosts.hostNow().location.get({ location: { directory: campaign.workspaceDir } })).slice(0, 400))
    for (let attempt = 1; attempt <= 5; attempt++) {
      await container.hosts.hostNow().location.reload({ location: { directory: campaign.workspaceDir } })
      await new Promise((r) => setTimeout(r, 1000))
      const namesNow = ((await container.agents.list(campaign.workspaceDir)).data ?? []).map((a: any) => a.id)
      console.log(`intento ${attempt}: agentes = ${namesNow.join(", ")}`)
      if (namesNow.includes("promoter")) break
    }
    const agents = await container.agents.list(campaign.workspaceDir)
    console.log("agents raw:", JSON.stringify(agents).slice(0, 600))
    const names = (agents.data ?? agents ?? []).map((a: any) => a.name ?? a.id)
    console.log("agentes:", names.join(", "))
    const skills = await container.skills.list(campaign.workspaceDir)
    console.log("skills raw:", JSON.stringify(skills).slice(0, 600))
    const skillIds = (skills.data ?? skills ?? []).map((s: any) => s.id ?? s.name)
    console.log("skills:", skillIds.join(", "))
    const mcp = await container.mcp.list(campaign.workspaceDir)
    console.log("mcp:", (mcp.data ?? []).map((m: any) => `${m.name}:${m.status?.type ?? m.status}`).join(", ") || "(ninguno)")
    const expect = ["promoter", "researcher", "publisher", "computer-operator"]
    const missing = expect.filter((e) => !names.includes(e))
    if (missing.length) throw new Error(`Faltan agentes: ${missing.join(", ")}`)
    if (!skillIds.some((s: string) => s.includes("app-promoter"))) throw new Error("Falta skill app-promoter")
    console.log("TEMPLATE OK")
  } finally {
    await container.stop()
    rmSync(dataDir, { recursive: true, force: true })
  }
}
main().catch((err) => { console.error("PROBE FAIL:", err); process.exit(1) })
