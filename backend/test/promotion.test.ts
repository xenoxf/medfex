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
import { AccountService } from "../src/services/promotion/AccountService.js"
import { PromotionService } from "../src/services/promotion/PromotionService.js"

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
      { kind: "video", label: "demo", mime: "video/mp4", base64: Buffer.from("mp4-bytes").toString("base64"), path: "demo.mp4" },
    ],
  })
  assert.ok(existsSync(campaign.briefPath))
  const brief = readFileSync(campaign.briefPath, "utf8")
  assert.match(brief, /quiero que promociones mi app/)
  assert.match(brief, /github\.com\/x\/y/)
  assert.match(brief, /\[video\].*demo\.mp4/)
  assert.ok(existsSync(join(campaign.workspaceDir, "resources", "README.md")))
  assert.ok(existsSync(join(campaign.workspaceDir, "resources", "shot.png")))
  assert.equal(readFileSync(join(campaign.workspaceDir, "resources", "shot.png"), "utf8"), "png-bytes")
  assert.ok(existsSync(join(campaign.workspaceDir, "resources", "demo.mp4")))
  assert.equal(readFileSync(join(campaign.workspaceDir, "resources", "demo.mp4"), "utf8"), "mp4-bytes")
})

test("WorkspaceService instala la plantilla OpenCode en la campaña", () => {
  const dir = tmp()
  const ws = new WorkspaceService(join(dir, "campaigns"))
  const campaign = ws.createWorkspace({ prompt: "promociona mi app", appName: "Tpl" })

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

test("AccountService guarda credenciales solo en local y las redacta en la API", () => {
  const dir = tmp()
  const campaignsDir = join(dir, "campaigns")
  const ws = new WorkspaceService(campaignsDir)
  const store = new CampaignStore(campaignsDir)
  const campaign = store.save(ws.createWorkspace({ prompt: "promociona mi app", appName: "Acc" }))
  const accounts = new AccountService(store)
  const saved = accounts.register(campaign.id, { channelID: "product-hunt", username: "miapp", email: "hola@miapp.example", password: "secreto-123" })
  assert.equal(saved.passwordSet, true)
  assert.equal("password" in saved, false)
  const raw = readFileSync(join(campaign.workspaceDir, ".accounts.json"), "utf8")
  assert.match(raw, /secreto-123/)
  assert.equal(accounts.list(campaign.id)[0]?.username, "miapp")
})

test("Kickoff autónomo: la instrucción inicial autoriza publicar y crear assets/cuentas", () => {
  const channels = new ChannelCatalogService()
  const promotion = new PromotionService({ channels } as never)
  const kickoff = promotion.buildKickoffPrompt({ id: "abc", channelIDs: ["devhunt"] } as never)
  assert.match(kickoff, /AUTORIZACIÓN TOTAL/)
  assert.match(kickoff, /PUBLICA directamente/)
  assert.match(kickoff, /\.accounts\.json/)
  assert.match(kickoff, /DevHunt/)
  assert.match(kickoff, /medfex-login/)
  assert.match(kickoff, /Ya inicié sesión, continuar/)
  assert.match(kickoff, /SOLO VE UN CHAT/)
  assert.ok(channels.get("devhunt"))
  assert.ok(channels.get("bluesky"))
  assert.ok(channels.recommend({ prompt: "mi herramienta para developers en github, un sdk" }).some((c) => c.id === "devhunt"))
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

test("saveAttachments guarda en resources/attachments, deduplica nombres y neutraliza rutas", () => {
  const dir = tmp()
  const ws = new WorkspaceService(join(dir, "campaigns"))
  const campaign = ws.createWorkspace({ prompt: "promociona mi app", appName: "AdjTest" })
  const saved = ws.saveAttachments(campaign, [
    { kind: "text", path: "notas.txt", content: "hola" },
    { kind: "text", path: "notas.txt", content: "otra vez" },
    { kind: "image", path: "../../fuera.png", mime: "image/png", base64: Buffer.from("png").toString("base64") },
    { kind: "file", path: "vacio.bin" },
  ])
  assert.deepEqual(saved, [
    "resources/attachments/notas.txt",
    "resources/attachments/notas-2.txt",
    "resources/attachments/fuera.png",
  ])
  assert.equal(readFileSync(join(campaign.workspaceDir, "resources", "attachments", "notas.txt"), "utf8"), "hola")
  assert.equal(readFileSync(join(campaign.workspaceDir, "resources", "attachments", "notas-2.txt"), "utf8"), "otra vez")
  assert.ok(existsSync(join(campaign.workspaceDir, "resources", "attachments", "fuera.png")))
  assert.equal(existsSync(join(dir, "fuera.png")), false)
})

test("promptCampaign con adjuntos guarda los archivos y se los menciona al agente", async () => {
  const dir = tmp()
  const campaignsDir = join(dir, "campaigns")
  const ws = new WorkspaceService(campaignsDir)
  const store = new CampaignStore(campaignsDir)
  const campaign = store.save(ws.createWorkspace({ prompt: "promociona mi app", appName: "AdjPrompt" }))
  store.update(campaign.id, { sessionID: "ses_adj" })
  let promptedText = ""
  let promptedFiles: Array<{ uri: string; name?: string; source?: { type: string } }> = []
  const fakeSessions = { prompt: async (_id: string, input: { text: string; files?: typeof promptedFiles }) => { promptedText = input.text; promptedFiles = input.files ?? [] } }
  const promotion = new PromotionService({
    campaignsStore: store,
    workspaces: ws,
    sessions: fakeSessions,
    audit: { record: () => {} },
  } as never)
  const pngBase64 = Buffer.from("png-imagen").toString("base64")
  await promotion.promptCampaign(campaign.id, "mira esto que te adjunto", [
    { kind: "text", path: "captura.txt", content: "contenido adjunto" },
    { kind: "image", path: "foto.png", mime: "image/png", base64: pngBase64 },
  ])
  assert.match(promptedText, /mira esto que te adjunto/)
  assert.match(promptedText, /resources\/attachments\/captura\.txt/)
  assert.equal(readFileSync(join(campaign.workspaceDir, "resources", "attachments", "captura.txt"), "utf8"), "contenido adjunto")
  assert.equal(promptedFiles.length, 1)
  assert.match(promptedFiles[0]!.uri, /^data:image\/png;base64,/)
  assert.equal(promptedFiles[0]!.uri.endsWith(pngBase64), true)
  assert.equal(promptedFiles[0]!.name, "foto.png")
  assert.equal(promptedFiles[0]!.source?.type, "inline")
})

test("promptCampaign reintenta sin multimodales si el host no decodifica la imagen adjunta", async () => {
  const dir = tmp()
  const campaignsDir = join(dir, "campaigns")
  const ws = new WorkspaceService(campaignsDir)
  const store = new CampaignStore(campaignsDir)
  const campaign = store.save(ws.createWorkspace({ prompt: "promociona mi app", appName: "AdjRota" }))
  store.update(campaign.id, { sessionID: "ses_rota" })
  const calls: Array<{ text: string; files?: unknown[] }> = []
  const fakeSessions = {
    prompt: async (_id: string, input: { text: string; files?: unknown[] }) => {
      calls.push(input)
      if (input.files?.length) throw new Error("InvalidRequestError: Image could not be decoded: rota.png")
    },
  }
  const promotion = new PromotionService({
    campaignsStore: store,
    workspaces: ws,
    sessions: fakeSessions,
    audit: { record: () => {} },
  } as never)
  await promotion.promptCampaign(campaign.id, "mira la imagen", [
    { kind: "image", path: "rota.png", mime: "image/png", base64: Buffer.from("no-es-png").toString("base64") },
  ])
  assert.equal(calls.length, 2)
  assert.equal(calls[0]!.files?.length, 1)
  assert.equal(calls[1]!.files, undefined)
  assert.match(calls[1]!.text, /resources\/attachments\/rota\.png/)
  assert.ok(existsSync(join(campaign.workspaceDir, "resources", "attachments", "rota.png")))
})

test("deleteCampaign borra la carpeta, elimina la sesión y cancela tareas pendientes", async () => {
  const dir = tmp()
  const campaignsDir = join(dir, "campaigns")
  const ws = new WorkspaceService(campaignsDir)
  const store = new CampaignStore(campaignsDir)
  const campaign = store.save(ws.createWorkspace({ prompt: "promociona mi app", appName: "BorrarTest" }))
  store.update(campaign.id, { sessionID: "ses_borrar" })
  let removedSession = ""
  const cancelled: string[] = []
  const fakeSessions = { remove: async (id: string) => { removedSession = id } }
  const fakeSchedules = {
    list: () => [
      { id: "job1", campaignID: campaign.id, kind: "weekly_review", status: "pending" },
      { id: "job2", campaignID: campaign.id, kind: "custom", status: "done" },
    ],
    cancel: (id: string) => { cancelled.push(id); return { id } },
  }
  const promotion = new PromotionService({
    campaignsStore: store,
    workspaces: ws,
    sessions: fakeSessions,
    schedules: fakeSchedules,
    audit: { record: () => {} },
  } as never)
  const result = await promotion.deleteCampaign(campaign.id)
  assert.equal(result.ok, true)
  assert.equal(removedSession, "ses_borrar")
  assert.deepEqual(cancelled, ["job1"])
  assert.equal(store.find(campaign.id), null)
  assert.equal(existsSync(campaign.workspaceDir), false)
  await assert.rejects(() => promotion.deleteCampaign(campaign.id))
})
