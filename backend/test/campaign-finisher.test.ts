import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { WorkspaceService } from "../src/services/promotion/WorkspaceService.js"
import { CampaignStore } from "../src/services/promotion/CampaignStore.js"
import { ChannelCatalogService } from "../src/services/promotion/ChannelCatalogService.js"
import { PromotionService, collectOutcomeUrls, decideFinisherAction, isOutcomeUrl, wantsUserInput } from "../src/services/promotion/PromotionService.js"

function tmp() {
  return mkdtempSync(join(tmpdir(), "medfex-finisher-"))
}

function makeCampaign(input: { prompt: string; targetUrl?: string; autonomous?: boolean }) {
  const dir = tmp()
  const campaignsDir = join(dir, "campaigns")
  const store = new CampaignStore(campaignsDir)
  const ws = new WorkspaceService(campaignsDir)
  const saved = store.save(ws.createWorkspace(input))
  store.update(saved.id, { sessionID: `ses_${saved.id}` })
  const campaign = store.get(saved.id)
  return { dir, store, ws, campaign }
}

test("isOutcomeUrl excluye el enlace objetivo, formularios y enlaces fuente del repo", () => {
  assert.equal(isOutcomeUrl("https://github.com/xenoxf/medfex", "https://github.com/xenoxf/medfex"), false)
  assert.equal(isOutcomeUrl("https://github.com/xenoxf/medfex/blob/main/.opencode/skills/app-promoter/SKILL.md", "https://github.com/xenoxf/medfex"), false)
  assert.equal(isOutcomeUrl("https://shareyourstartup.com/submit.html", "https://github.com/xenoxf/medfex"), false)
  assert.equal(isOutcomeUrl("https://www.producthunt.com/login", "https://github.com/xenoxf/medfex"), false)
  assert.equal(isOutcomeUrl("https://mcp.directory/skills", "https://github.com/xenoxf/medfex"), true)
  assert.equal(isOutcomeUrl("https://www.producthunt.com/posts/medfex", "https://github.com/xenoxf/medfex"), true)
})

test("collectOutcomeUrls lee la sección URL pública de drafts y Publicaciones de RESUMEN", () => {
  const { campaign } = makeCampaign({ prompt: "promociona mi app", targetUrl: "https://github.com/xenoxf/medfex" })
  mkdirSync(join(campaign.workspaceDir, "drafts"), { recursive: true })
  writeFileSync(join(campaign.workspaceDir, "drafts", "mcp-directory.md"), [
    "# mcp-directory",
    "",
    "## URL pública",
    "ENVIADO 2026-12-11 (pendiente de revisión): ver https://mcp.directory/skills y el repo https://github.com/xenoxf/medfex/blob/main/README.md",
    "",
    "## Notas",
    "https://ejemplo-no-cuenta.test/esta-url-no-debe-contar",
  ].join("\n"))
  writeFileSync(join(campaign.workspaceDir, "RESUMEN.md"), [
    "# Resumen",
    "",
    "## Publicaciones",
    "- Enviado: https://www.producthunt.com/posts/medfex",
    "",
    "## Bloqueos",
    "- https://no-contar.test/bloqueo",
  ].join("\n"))
  const urls = collectOutcomeUrls(campaign.workspaceDir, "https://github.com/xenoxf/medfex")
  assert.deepEqual(urls.sort(), ["https://mcp.directory/skills", "https://www.producthunt.com/posts/medfex"])
})

test("decideFinisherAction: con resultados cierra y termina; sin resultados empuja hasta agotar", () => {
  assert.equal(decideFinisherAction({ outcomeCount: 1, attempts: 0, closingSent: false, lastAssistantText: "Listo" }), "closing")
  assert.equal(decideFinisherAction({ outcomeCount: 1, attempts: 2, closingSent: true, lastAssistantText: "Listo" }), "done")
  assert.equal(decideFinisherAction({ outcomeCount: 0, attempts: 0, closingSent: false, lastAssistantText: "No pude publicar nada porque los sitios piden email." }), "push")
  assert.equal(decideFinisherAction({ outcomeCount: 0, attempts: 3, closingSent: false, lastAssistantText: "Todo bloqueado." }), "closing")
  assert.equal(decideFinisherAction({ outcomeCount: 0, attempts: 3, closingSent: true, lastAssistantText: "Resumen final." }), "done")
})

test("wantsUserInput detecta la petición de email o de sesión y no una excusa suelta", () => {
  assert.equal(wantsUserInput("Si me pasas un email de contacto que sí leas, desbloqueo la siguiente tanda."), true)
  assert.equal(wantsUserInput("```medfex-login {\"platform\":\"netlify\"} ```"), true)
  assert.equal(wantsUserInput("Necesito tu sesión en Product Hunt para publicar: inicia sesión y avísame."), true)
  assert.equal(wantsUserInput("El formulario pedía un email y no había ninguno en el brief, así que seguí con otro canal."), false)
  assert.equal(wantsUserInput("Publiqué tu oferta en X: https://example.test/posts/medfex"), false)
})

test("onTurnSucceeded sin resultados verificados empuja, cierra y marca la campaña done", async () => {
  const { store, ws, campaign } = makeCampaign({ prompt: "promociona mi app", targetUrl: "https://github.com/xenoxf/medfex" })
  const sent: string[] = []
  const fakeSessions = {
    messages: async () => ({ busy: false, data: [{ role: "assistant", kind: "message", text: "Los sitios me lo bloquearon todo, no pude publicar nada." }] }),
    prompt: async (_id: string, input: { text: string }) => { sent.push(input.text) },
  }
  const promotion = new PromotionService({
    campaignsStore: store,
    workspaces: ws,
    sessions: fakeSessions,
    channels: new ChannelCatalogService(),
    audit: { record: () => {} },
    fetchOutcomeUrl: async () => false,
  } as never)
  for (let i = 0; i < 5; i++) await promotion.onTurnSucceeded(campaign.sessionID!)
  assert.equal(sent.length, 4)
  assert.match(sent[0]!, /Empuje automático 1 de 3/)
  assert.match(sent[0]!, /pidiendo ese email a la persona/)
  assert.match(sent[3]!, /mensaje final/)
  assert.equal(store.get(campaign.id).status, "done")
})

test("onTurnSucceeded con URL muerta no da el resultado por bueno y empuja de nuevo", async () => {
  const { store, ws, campaign } = makeCampaign({ prompt: "promociona mi app", targetUrl: "https://example.com" })
  mkdirSync(join(campaign.workspaceDir, "drafts"), { recursive: true })
  writeFileSync(join(campaign.workspaceDir, "drafts", "inventado.md"), "# inventado\n\n## URL pública\nPublicado: https://dominio-inventado-que-no-existe.test/posts/fake\n")
  const sent: string[] = []
  const fakeSessions = {
    messages: async () => ({ busy: false, data: [{ role: "assistant", kind: "message", text: "Ya publiqué tu oferta en Inventado: https://dominio-inventado-que-no-existe.test/posts/fake" }] }),
    prompt: async (_id: string, input: { text: string }) => { sent.push(input.text) },
  }
  const promotion = new PromotionService({
    campaignsStore: store,
    workspaces: ws,
    sessions: fakeSessions,
    channels: new ChannelCatalogService(),
    audit: { record: () => {} },
    fetchOutcomeUrl: async () => false,
  } as never)
  await promotion.onTurnSucceeded(campaign.sessionID!)
  assert.equal(sent.length, 1)
  assert.match(sent[0]!, /Empuje automático 1 de 3/)
  assert.notEqual(store.get(campaign.id).status, "done")
})

test("onTurnSucceeded con resultado vivo pide el cierre de éxitos y al turno siguiente termina done", async () => {
  const { store, ws, campaign } = makeCampaign({ prompt: "promociona mi app", targetUrl: "https://github.com/xenoxf/medfex" })
  mkdirSync(join(campaign.workspaceDir, "drafts"), { recursive: true })
  writeFileSync(join(campaign.workspaceDir, "drafts", "mcp-directory.md"), "# mcp-directory\n\n## URL pública\nEnviado para revisión: https://mcp.directory/skills\n")
  const sent: string[] = []
  const fakeSessions = {
    messages: async () => ({ busy: false, data: [{ role: "assistant", kind: "message", text: "Envié tu skill a MCP.Directory para revisión." }] }),
    prompt: async (_id: string, input: { text: string }) => { sent.push(input.text) },
  }
  const promotion = new PromotionService({
    campaignsStore: store,
    workspaces: ws,
    sessions: fakeSessions,
    channels: new ChannelCatalogService(),
    audit: { record: () => {} },
    fetchOutcomeUrl: async () => true,
  } as never)
  await promotion.onTurnSucceeded(campaign.sessionID!)
  assert.equal(sent.length, 1)
  assert.match(sent[0]!, /SOLO los éxitos verificados/)
  assert.match(sent[0]!, /Nada de excusas/)
  await promotion.onTurnSucceeded(campaign.sessionID!)
  assert.equal(store.get(campaign.id).status, "done")
})

test("onTurnSucceeded espera sin empujar cuando el agente ya pidió el email en el chat", async () => {
  const { store, ws, campaign } = makeCampaign({ prompt: "promociona mi app", targetUrl: "https://example.com" })
  const sent: string[] = []
  const fakeSessions = {
    messages: async () => ({ busy: false, data: [{ role: "assistant", kind: "message", text: "Si me pasas un email de contacto de tu producto, publico en los sitios que lo piden." }] }),
    prompt: async (_id: string, input: { text: string }) => { sent.push(input.text) },
  }
  const promotion = new PromotionService({
    campaignsStore: store,
    workspaces: ws,
    sessions: fakeSessions,
    channels: new ChannelCatalogService(),
    audit: { record: () => {} },
    fetchOutcomeUrl: async () => false,
  } as never)
  await promotion.onTurnSucceeded(campaign.sessionID!)
  assert.equal(sent.length, 0)
  assert.notEqual(store.get(campaign.id).status, "done")
})

test("onTurnSucceeded usa el último mensaje del agente por hora aunque la lista venga desordenada", async () => {
  const { store, ws, campaign } = makeCampaign({ prompt: "promociona mi app", targetUrl: "https://example.com" })
  const sent: string[] = []
  const fakeSessions = {
    messages: async () => ({
      busy: false,
      data: [
        { role: "assistant", kind: "message", text: "Si me pasas un email de contacto de tu producto, publico en los sitios que lo piden.", ts: 300 },
        { role: "assistant", kind: "message", text: "Share Your Startup exige tu email en el formulario.", ts: 100 },
        { role: "assistant", kind: "message", text: "Los sitios piden email, sigo mirando.", ts: 200 },
      ],
    }),
    prompt: async (_id: string, input: { text: string }) => { sent.push(input.text) },
  }
  const promotion = new PromotionService({
    campaignsStore: store,
    workspaces: ws,
    sessions: fakeSessions,
    channels: new ChannelCatalogService(),
    audit: { record: () => {} },
    fetchOutcomeUrl: async () => false,
  } as never)
  await promotion.onTurnSucceeded(campaign.sessionID!)
  assert.equal(sent.length, 0)
})

test("onTurnSucceeded no toca campañas con revisión manual (autonomous:false)", async () => {
  const { store, ws, campaign } = makeCampaign({ prompt: "promociona mi app", autonomous: false })
  const sent: string[] = []
  const fakeSessions = {
    messages: async () => ({ busy: false, data: [{ role: "assistant", kind: "message", text: "Borradores listos para revisar." }] }),
    prompt: async (_id: string, input: { text: string }) => { sent.push(input.text) },
  }
  const promotion = new PromotionService({
    campaignsStore: store,
    workspaces: ws,
    sessions: fakeSessions,
    channels: new ChannelCatalogService(),
    audit: { record: () => {} },
    fetchOutcomeUrl: async () => false,
  } as never)
  await promotion.onTurnSucceeded(campaign.sessionID!)
  assert.equal(sent.length, 0)
})
