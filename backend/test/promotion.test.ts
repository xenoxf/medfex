import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, existsSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { WorkspaceService } from "../src/services/promotion/WorkspaceService.js"
import { CampaignStore } from "../src/services/promotion/CampaignStore.js"
import { DraftService } from "../src/services/promotion/DraftService.js"
import { ChannelCatalogService } from "../src/services/promotion/ChannelCatalogService.js"
import { AuditService } from "../src/services/promotion/AuditService.js"
import { ApprovalGateService } from "../src/services/promotion/ApprovalGateService.js"

function tmp() {
  return mkdtempSync(join(tmpdir(), "medfex-test-"))
}

test("WorkspaceService crea brief.md y copia recursos", () => {
  const dir = tmp()
  const ws = new WorkspaceService(join(dir, "campaigns"))
  const campaign = ws.createWorkspace({
    prompt: "quiero que promociones mi app",
    appName: "Medfex Test",
    appUrl: "https://example.com",
    githubRepo: "https://github.com/x/y",
    resources: [
      { kind: "markdown", label: "README", content: "# Hola", path: "README.md" },
      { kind: "url", url: "https://example.com/demo" },
      { kind: "image", label: "shot", mime: "image/png", base64: Buffer.from("png-bytes").toString("base64"), path: "shot.png" },
    ],
  })
  assert.ok(existsSync(campaign.briefPath))
  const brief = readFileSync(campaign.briefPath, "utf8")
  assert.match(brief, /quiero que promociones mi app/)
  assert.match(brief, /github\.com\/x\/y/)
  assert.ok(existsSync(join(campaign.workspaceDir, "resources", "README.md")))
  assert.ok(existsSync(join(campaign.workspaceDir, "resources", "shot.png")))
  assert.equal(readFileSync(join(campaign.workspaceDir, "resources", "shot.png"), "utf8"), "png-bytes")
})

test("WorkspaceService instala la plantilla OpenCode en la campaña", () => {
  const dir = tmp()
  const ws = new WorkspaceService(join(dir, "campaigns"))
  const campaign = ws.createWorkspace({ prompt: "promociona mi app", appName: "Tpl" })
  // En el repo la plantilla existe en .opencode/ y debe copiarse al workspace.
  assert.ok(existsSync(join(campaign.workspaceDir, "opencode.jsonc")), "config copiada")
  assert.ok(existsSync(join(campaign.workspaceDir, ".opencode", "agents", "promoter.md")), "agente promoter copiado")
  assert.ok(existsSync(join(campaign.workspaceDir, ".opencode", "skills", "app-promoter", "SKILL.md")), "skill copiada")
  assert.ok(existsSync(join(campaign.workspaceDir, "AGENTS.md")), "instrucciones copiadas")
})

test("CampaignStore + DraftService: persistencia y exportación .md", () => {
  const dir = tmp()
  const campaignsDir = join(dir, "campaigns")
  const ws = new WorkspaceService(campaignsDir)
  const store = new CampaignStore(campaignsDir)
  const campaign = store.save(ws.createWorkspace({ prompt: "promociona mi app", appName: "X" }))
  const drafts = new DraftService(store)
  const draft = drafts.create(campaign.id, { channelID: "product-hunt", title: "X — haz Y sin Z", body: "Construí X porque…" })
  assert.equal(drafts.get(campaign.id, draft.id).status, "draft")
  assert.ok(existsSync(join(campaign.workspaceDir, "drafts", "product-hunt.md")))
  const updated = drafts.update(campaign.id, draft.id, { status: "approved" })
  assert.equal(updated.status, "approved")
  assert.equal(store.get(campaign.id).draftIDs.includes(draft.id), true)
})

test("ChannelCatalogService recomienda según pistas", () => {
  const catalog = new ChannelCatalogService()
  const recs = catalog.recommend({ prompt: "Soy dev, quiero users para mi herramienta open-source en github" }, 8)
  assert.ok(recs.length > 0)
  assert.ok(recs.some((r) => r.id === "hacker-news"))
  assert.equal(catalog.get("no-existe"), undefined)
})

test("ApprovalGateService degrada always->once al publicar y audita", async () => {
  const dir = tmp()
  const audit = new AuditService(dir)
  let replied: unknown = null
  const fakePermissions = { reply: async (...args: unknown[]) => { replied = args } } as never
  const gate = new ApprovalGateService(fakePermissions, audit, true)
  assert.equal(gate.classify("playwright_click", ["https://www.producthunt.com/submit"]), "publish")
  const res = await gate.decide({ sessionID: "ses_1", requestID: "req_1", decision: "always", action: "playwright_click", resources: ["producthunt.com/submit"] })
  assert.equal(res.effectiveDecision, "once")
  assert.equal(res.downgraded, true)
  assert.match(JSON.stringify(replied), /once/)
  assert.equal(audit.list().length, 1)
  assert.throws(() => gate.assertDraftPublishable({ status: "draft" }), /aprobación humana/)
  gate.assertDraftPublishable({ status: "approved" })
})
