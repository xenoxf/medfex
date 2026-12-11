import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, existsSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ConnectorService } from "../src/services/landing/ConnectorService.js"
import { LandingService } from "../src/services/landing/LandingService.js"
import { WorkspaceService } from "../src/services/promotion/WorkspaceService.js"
import { CampaignStore } from "../src/services/promotion/CampaignStore.js"

test("ConnectorService: MCPs oficiales y orden computer_use→mcp→user_session", () => {
  const c = new ConnectorService()
  assert.equal(c.get("netlify")?.mcpUrl, "https://mcp.netlify.com/mcp")
  assert.equal(c.get("vercel")?.mcpUrl, "https://mcp.vercel.com")
  assert.equal(c.get("wix")?.mcpUrl, "https://mcp.wix.com/mcp")
  assert.deepEqual(c.accessPaths("netlify"), ["computer_use", "mcp", "user_session"])
  assert.deepEqual(c.accessPaths("netlify", { computerUseReliable: false, mcpConnected: true }), ["mcp", "user_session", "computer_use"])
  assert.deepEqual(c.accessPaths("vercel", { computerUseReliable: false }), ["user_session", "mcp", "computer_use"])
  const intent = c.connectIntent("vercel")
  assert.equal(intent.status, "awaiting_user_signin")
  assert.match(intent.buttonLabel, /Conectar con Vercel/)
  assert.throws(() => c.accessPaths("gitlab"), /Plataforma desconocida/)
})

test("LandingService genera HTML escapado y despliega por la vía preferida", async () => {
  const dir = mkdtempSync(join(tmpdir(), "medfex-land-"))
  const campaignsDir = join(dir, "campaigns")
  const ws = new WorkspaceService(campaignsDir)
  const store = new CampaignStore(campaignsDir)
  const campaign = store.save(ws.createWorkspace({ prompt: "promociona <script>alert(1)</script>", appName: "A<B>pp", appUrl: "https://example.com", websiteMode: "create" }))
  store.update(campaign.id, { sessionID: "ses_land" })

  const prompts: string[] = []
  const fakeSessions = { prompt: async (_id: string, input: { text: string }) => { prompts.push(input.text) } } as never
  const fakeMcp = { list: async () => ({ data: [] }) } as never
  const landing = new LandingService({ campaigns: store, sessions: fakeSessions, mcp: fakeMcp, connectors: new ConnectorService() })

  const site = landing.generate(campaign.id)
  assert.ok(existsSync(join(site.localDir, "index.html")))
  const html = readFileSync(join(site.localDir, "index.html"), "utf8")
  assert.doesNotMatch(html, /<script>alert/)
  assert.match(html, /&lt;script&gt;/)

  const deployed = await landing.deploy(campaign.id, "netlify")
  assert.equal(deployed.accessPath, "computer_use")
  assert.match(prompts[0]!, /COMPUTER USE/)
  const deployed2 = await landing.deploy(campaign.id, "vercel", { computerUseReliable: false })
  assert.equal(deployed2.accessPath, "user_session")
  assert.equal(deployed2.connectIntent?.platform, "vercel")
})
