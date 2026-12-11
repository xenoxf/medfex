import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { summarizeToolInput, toVisibleChatMessages } from "../src/services/opencode/ChatMessageVisibility.js"
import { detectWebsiteMode, resolveWebsiteMode } from "../src/services/promotion/websiteMode.js"
import { CampaignStore } from "../src/services/promotion/CampaignStore.js"
import { WorkspaceService } from "../src/services/promotion/WorkspaceService.js"
import { LandingService } from "../src/services/landing/LandingService.js"
import { ConnectorService } from "../src/services/landing/ConnectorService.js"
import { PromotionService } from "../src/services/promotion/PromotionService.js"
import { createContainer } from "../src/container.js"
import { ChannelCatalogService, loginTierOf, sortByLoginTier } from "../src/services/promotion/ChannelCatalogService.js"

const kickoff = "Trabaja en la campaña abcdef12. Lee primero brief.md y resources/.\nAUTORIZACIÓN TOTAL: la instrucción inicial autoriza todo.\nLA PERSONA SOLO VE UN CHAT:\n```medfex-login\n{\"platform\":\"netlify\",\"reason\":\"Necesito tu sesión en Netlify para publicar tu página\"}\n```"

test("chat visible: el kickoff interno no aparece como mensaje de la persona ni genera tarjeta de login", () => {
  const result = toVisibleChatMessages({
    data: [
      { id: "m_user_real", type: "user", time: { created: 3000 }, text: "Recuerda: no crees ningún sitio web nuevo" },
      { id: "m_kickoff", type: "user", time: { created: 1000 }, text: kickoff, skills: [{ id: "app-promoter", name: "App Promoter", text: "skill interna" }] },
      { id: "m_synth", type: "synthetic", time: { created: 1500 }, text: "nota interna del runtime" },
      { id: "m_system", type: "system", time: { created: 1600 }, text: "instrucción de sistema" },
      { id: "m_skill", type: "skill", time: { created: 1700 }, text: "contenido de skill" },
      { id: "m_shell", type: "shell", time: { created: 1800 }, command: "ls", output: { output: "secreto" } },
      { id: "m_sw", type: "agent-switched", time: { created: 1900 }, agent: "promoter" },
    ],
    cursor: null,
  })
  assert.deepEqual(result.data.map((m) => m.id), ["m_user_real"])
  assert.equal(result.data[0]!.role, "user")
  assert.equal(result.busy, true)
  assert.equal(result.activityPhase, "thinking")
})

test("chat visible: del asistente se muestra texto, pensamiento y herramienta en orden, estilo OpenChamber", () => {
  const result = toVisibleChatMessages({
    data: [
      {
        id: "m_asst",
        type: "assistant",
        model: { id: "meta/muse-ember-1.1:free", providerID: "openrouter" },
        time: { created: 5000, completed: 6000 },
        finish: "stop",
        content: [
          { type: "reasoning", text: "estoy pensando en voz interna" },
          { type: "text", text: "Subí tu app a DevHunt: https://devhunt.org/x" },
          { type: "tool", id: "tool_1", name: "read", time: { created: 5100, completed: 5600 }, state: { status: "completed", input: { file_path: "brief.md" }, content: [{ type: "text", text: "salida de herramienta" }] } },
        ],
      },
      { id: "m_idle", type: "idle", time: { created: 6100 }, outcome: "succeeded" },
    ],
  })
  assert.equal(result.data.length, 3)
  assert.equal(result.data[0]!.kind, "activity")
  assert.equal(result.data[0]!.activityKind, "reasoning")
  assert.equal(result.data[0]!.text, "estoy pensando en voz interna")
  assert.equal(result.data[0]!.partOf, "m_asst")
  assert.equal(result.data[0]!.ordinal, 0)
  assert.equal(result.data[1]!.kind, "message")
  assert.equal(result.data[1]!.text, "Subí tu app a DevHunt: https://devhunt.org/x")
  assert.equal(result.data[2]!.kind, "activity")
  assert.equal(result.data[2]!.activityKind, "tool")
  assert.equal(result.data[2]!.toolName, "read")
  assert.equal(result.data[2]!.toolCategory, "reading")
  assert.equal(result.data[2]!.toolStatus, "completed")
  assert.equal(result.data[2]!.toolInputSummary, "brief.md")
  assert.equal(result.data[2]!.toolOutput, "salida de herramienta")
  assert.equal(result.data[2]!.durationMs, 500)
  assert.equal(result.data[1]!.modelLabel, "meta/muse-ember-1.1:free")
  assert.equal(result.data[1]!.turnDurationMs, 1000)
  assert.equal(result.data[1]!.endedAt, 6000)
  assert.equal(result.busy, false)
})

test("chat visible: el resumen de una herramienta prioriza el comando ejecutado", () => {
  const result = toVisibleChatMessages({
    data: [{
      id: "m_bash",
      type: "assistant",
      time: { created: 1000 },
      content: [{ type: "tool", id: "t1", name: "bash", state: { status: "error", error: "exit 2: no existe drafts", input: { command: "ls -la drafts", description: "listar" }, content: [{ type: "text", text: "sin drafts" }] } }],
    }],
  })
  assert.equal(result.data[0]!.toolInputSummary, "ls -la drafts")
  assert.equal(result.data[0]!.toolStatus, "error")
  assert.ok(result.data[0]!.toolOutput?.includes("exit 2: no existe drafts"))
  assert.equal(result.data[0]!.toolCategory, "running")
})

test("chat visible: finish unknown con la última parte ya ejecutada no queda ocupado para siempre", () => {
  const result = toVisibleChatMessages({
    data: [{
      id: "m_unknown",
      type: "assistant",
      time: { created: 1000 },
      finish: "unknown",
      content: [{ type: "tool", id: "t1", name: "bash", state: { status: "completed", input: { command: "ls" }, content: [{ type: "text", text: "ok" }] } }],
    }],
  })
  assert.equal(result.busy, false)
})

test("chat visible: un turno fallido se muestra UNA vez como error llano, sin JSON crudo", () => {
  const quota = { type: "provider.free-limit", message: "Free usage limit reached. Connect a provider", status: 429, response: { body: "{\"error\":\"no mostrar\"}" } }
  const result = toVisibleChatMessages({
    data: [
      { id: "m_idle_failed", type: "idle", time: { created: 9000 }, outcome: "failed", error: quota },
      { id: "m_asst_failed", type: "assistant", time: { created: 8900 }, finish: "error", error: quota, content: [] },
      { id: "m_user", type: "user", time: { created: 8000 }, text: "promociona mi app" },
    ],
  })
  const errors = result.data.filter((m) => m.kind === "error")
  assert.equal(errors.length, 1)
  assert.equal(errors[0]!.errorCode, "provider.free-limit")
  assert.ok(!JSON.stringify(errors).includes("no mostrar"))
  assert.equal(result.busy, false)
})

test("chat visible: ocupado cuando el último mensaje es del asistente sin terminar, con fase y herramienta", () => {
  const thinking = toVisibleChatMessages({ data: [{ id: "a1", type: "assistant", time: { created: 100 }, content: [{ type: "reasoning", text: "..." }] }] })
  assert.equal(thinking.busy, true)
  assert.equal(thinking.activityPhase, "thinking")
  assert.equal(thinking.data.length, 1)
  assert.equal(thinking.data[0]!.kind, "activity")
  assert.equal(thinking.data[0]!.activityKind, "reasoning")

  const tooling = toVisibleChatMessages({ data: [{ id: "a2", type: "assistant", time: { created: 100 }, content: [{ type: "tool", name: "playwright_browser_navigate", state: { status: "running", input: {} } }] }] })
  assert.equal(tooling.busy, true)
  assert.equal(tooling.activityPhase, "tool")
  assert.equal(tooling.activityTool, "browser")

  const searching = toVisibleChatMessages({ data: [{ id: "a3", type: "assistant", time: { created: 100 }, content: [{ type: "tool", name: "websearch", state: { status: "running", input: {} } }] }] })
  assert.equal(searching.activityTool, "searching")
})

test("chat visible: el resumen de una herramienta nunca muestra contraseñas ni tokens", () => {
  const porElemento = summarizeToolInput({ target: "f62e537", text: "clave-super-secreta-123", element: "Password" })
  assert.ok(!porElemento.includes("clave-super-secreta-123"), porElemento)
  assert.match(porElemento, /•+/)
  const porClave = summarizeToolInput({ password: "clave-super-secreta-123", element: "Name" })
  assert.ok(!porClave.includes("clave-super-secreta-123"), porClave)
  const normal = summarizeToolInput({ target: "f1", text: "Medfex", element: "Your product name" })
  assert.match(normal, /text=Medfex/)
  const tooling = toVisibleChatMessages({ data: [{ id: "a9", type: "assistant", time: { created: 100 }, content: [{ type: "tool", name: "playwright_browser_type", state: { status: "completed", input: { target: "f1", text: "clave-super-secreta-123", element: "Confirm your password" } } }] }] })
  const entry = tooling.data.find((message) => message.kind === "activity")!
  assert.ok(!(entry.toolInputSummary ?? "").includes("clave-super-secreta-123"), entry.toolInputSummary)
  assert.ok(!(entry.toolInputDetail ?? "").includes("clave-super-secreta-123"), entry.toolInputDetail)
})

test("websiteMode: detección en texto libre ES/EN y por defecto no crear", () => {
  assert.equal(detectWebsiteMode("QUieor que promociones mi app y no crees un sitio web"), "none")
  assert.equal(detectWebsiteMode("No crees un sitio web nuevo ni me pidas Netlify, usa anim-bit.vercel.app"), "none")
  assert.equal(detectWebsiteMode("please do not create a website, just use my repo"), "none")
  assert.equal(detectWebsiteMode("Sigue un poco más, sin crear ninguna web nueva"), "none")
  assert.equal(detectWebsiteMode("otra prueba de actividad, sin web nueva"), "none")
  assert.equal(detectWebsiteMode("ya tengo web, úsala tal cual"), "existing")
  assert.equal(detectWebsiteMode("créame una landing para mi app"), "create")
  assert.equal(detectWebsiteMode("create a landing page for my app"), "create")
  assert.equal(detectWebsiteMode("promociona mi app de notas"), undefined)
  assert.equal(resolveWebsiteMode({ prompt: "promociona mi app" }), "none")
  assert.equal(resolveWebsiteMode({ prompt: "promociona mi app", appUrl: "https://x.example" }), "existing")
  assert.equal(resolveWebsiteMode({ prompt: "no crees web", websiteMode: "create" }), "create")
})

test("websiteMode: el kickoff prohíbe la web cuando la persona dijo que no", async () => {
  const dir = mkdtempSync(join(tmpdir(), "medfex-kickoff-"))
  const container = createContainer({ dataDir: dir, campaignsDir: join(dir, "campaigns"), databasePath: join(dir, "t.db"), token: "token-de-test-con-longitud-suficiente" })
  const ws = new WorkspaceService(join(dir, "campaigns"))
  const campaign = container.campaignsStore.save(ws.createWorkspace({ prompt: "promociona mi app y no crees un sitio web", appUrl: "https://anim-bit.vercel.app" }))
  campaign.channelIDs = ["product-hunt"]
  const kickoffPrompt = container.promotion.buildKickoffPrompt(campaign)
  assert.match(kickoffPrompt, /PÁGINA WEB: la persona NO quiere/)
  assert.match(kickoffPrompt, /prohibido pedir sesión en Netlify\/Vercel\/Wix/)
  assert.doesNotMatch(kickoffPrompt, /Tu página ya está en vivo en Netlify/)
  const brief = await import("node:fs").then((fs) => fs.readFileSync(campaign.briefPath, "utf8"))
  assert.match(brief, /websiteMode=none/)
  assert.equal(ws.createWorkspace({ prompt: "hola", websiteMode: "create" }).input.websiteMode, "create")
  assert.ok(PromotionService.AGENT === "promoter")
})

test("LandingService: sin opt-in no genera ni despliega; con cambios por chat el store persiste websiteMode", async () => {
  const dir = mkdtempSync(join(tmpdir(), "medfex-nolanding-"))
  const campaignsDir = join(dir, "campaigns")
  const ws = new WorkspaceService(campaignsDir)
  const store = new CampaignStore(campaignsDir)
  const campaign = store.save(ws.createWorkspace({ prompt: "promociona y no crees un sitio web", appUrl: "https://x.example" }))
  store.update(campaign.id, { sessionID: "ses_nw" })
  const landing = new LandingService({
    campaigns: store,
    sessions: { prompt: async () => { throw new Error("no debería llamar al agente") } } as never,
    mcp: { list: async () => ({ data: [] }) } as never,
    connectors: new ConnectorService(),
  })
  assert.throws(() => landing.generate(campaign.id), /no tiene activada la creación de página web/)
  await assert.rejects(() => landing.deploy(campaign.id, "netlify"), /no tiene activada la creación de página web/)

  const updated = store.updateInput(campaign.id, { websiteMode: "create" })
  assert.equal(updated.input.websiteMode, "create")
  assert.equal(store.get(campaign.id).input.websiteMode, "create")
  assert.throws(() => store.updateInput(campaign.id, { websiteMode: "inventado" as never }), /websiteMode inválido/)
})

test("fases de login: todo el catálogo tiene nivel coherente y los de sesión personal son solo los esperados", () => {
  const catalog = new ChannelCatalogService()
  for (const channel of catalog.list()) {
    const tier = loginTierOf(channel)
    assert.ok(tier === "none" || tier === "agent-account" || tier === "user-login", channel.id)
    if (!channel.needsAccount) assert.equal(tier, "none", channel.id)
  }
  assert.deepEqual(catalog.list().filter((c) => loginTierOf(c) === "user-login").map((c) => c.id).sort(), ["bing-places", "blogger", "ebay", "etsy", "facebook-marketplace", "github-discussions", "google-business", "instagram", "linkedin", "quora", "tiktok", "udemy", "wellfound", "x-twitter", "youtube-shorts"])
  const ordered = sortByLoginTier([catalog.get("linkedin")!, catalog.get("product-hunt")!, catalog.get("launching-next")!]).map((c) => c.id)
  assert.deepEqual(ordered, ["launching-next", "product-hunt", "linkedin"])
})

test("fases de login: recommend prioriza sin-cuenta y cuenta-del-producto y respeta elecciones explícitas", () => {
  const catalog = new ChannelCatalogService()
  const recs = catalog.recommend({ prompt: "herramienta indie para developers" }, 12)
  const ranks = recs.map((c) => loginTierOf(c))
  assert.equal(ranks[0], "none")
  assert.ok(ranks.slice(0, 8).every((tier) => tier !== "user-login"))
  const explicit = catalog.recommend({ prompt: "irrelevante", channelIDs: ["linkedin"] }, 4)
  assert.equal(explicit[0]!.id, "linkedin")
})

test("fases de login: el kickoff ordena por fases y lista primero lo publicable sin la persona", async () => {
  const dir = mkdtempSync(join(tmpdir(), "medfex-fases-"))
  const container = createContainer({ dataDir: dir, campaignsDir: join(dir, "campaigns"), databasePath: join(dir, "t.db"), token: "token-de-test-con-longitud-suficiente" })
  const ws = new WorkspaceService(join(dir, "campaigns"))
  const campaign = container.campaignsStore.save(ws.createWorkspace({ prompt: "promociona mi app" }))
  campaign.channelIDs = ["linkedin", "product-hunt", "launching-next"]
  const kickoffPrompt = container.promotion.buildKickoffPrompt(campaign)
  assert.match(kickoffPrompt, /FASE 1 — CERO CLICS/)
  assert.match(kickoffPrompt, /FASE 2 — SESIÓN DE LA PERSONA, SOLO AL FINAL/)
  assert.match(kickoffPrompt, /prohibido emitir bloques medfex-login/)
  const idxUneed = kickoffPrompt.indexOf("(launching-next,")
  const idxPh = kickoffPrompt.indexOf("(product-hunt,")
  const idxLi = kickoffPrompt.indexOf("(linkedin,")
  assert.ok(idxUneed >= 0 && idxUneed < idxPh && idxPh < idxLi, `orden en kickoff: launching-next=${idxUneed} product-hunt=${idxPh} linkedin=${idxLi}`)
  assert.match(kickoffPrompt, /\[sin cuenta\] Launching Next/)
  assert.match(kickoffPrompt, /\[sesión de la persona \(solo al final\)\] LinkedIn/)
  const brief = await import("node:fs").then((fs) => fs.readFileSync(campaign.briefPath, "utf8"))
  assert.match(brief, /FASE 1 \(cero clics\)/)
})

test("CampaignStore.applyExecutionOutcome: failed al fallar la ejecución y researching al arrancar", () => {
  const dir = mkdtempSync(join(tmpdir(), "medfex-outcome-"))
  const campaignsDir = join(dir, "campaigns")
  mkdirSync(campaignsDir, { recursive: true })
  const store = new CampaignStore(campaignsDir)
  const ws = new WorkspaceService(campaignsDir)
  const campaign = store.save(ws.createWorkspace({ prompt: "promociona mi app" }))
  store.update(campaign.id, { sessionID: "ses_out", status: "researching" })
  assert.equal(store.applyExecutionOutcome("ses_out", "failed")?.status, "failed")
  assert.equal(store.applyExecutionOutcome("ses_out", "started")?.status, "researching")
  assert.equal(store.applyExecutionOutcome("ses_out", "succeeded")?.status, "waiting")
  assert.equal(store.applyExecutionOutcome("ses_out", "started")?.status, "researching")
  assert.equal(store.applyExecutionOutcome("ses_out", "interrupted")?.status, "waiting")
  assert.equal(store.applyExecutionOutcome("ses_inexistente", "failed"), null)
  assert.equal(store.findBySessionID("ses_out")?.id, campaign.id)
})
