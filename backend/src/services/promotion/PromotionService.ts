import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import type { BackendConfig } from "../../types/config.js"
import type { AppResource, Campaign, PromotionChannel, PromotionInput, ScheduledJob, ToolchainReport } from "../../types/promotion.js"
import { badRequest, notFound } from "../errors.js"
import type { SessionService } from "../opencode/SessionService.js"
import type { PromptFileInput } from "../../types/opencode.js"
import type { OpenCodeHostService } from "../opencode/OpenCodeHostService.js"
import type { McpService } from "../opencode/McpService.js"
import type { BrowserService } from "../browser/BrowserService.js"
import type { ComputerUseService } from "../computer-use/ComputerUseService.js"
import type { WorkspaceService } from "./WorkspaceService.js"
import type { CampaignStore } from "./CampaignStore.js"
import type { ChannelCatalogService } from "./ChannelCatalogService.js"
import type { AuditService } from "./AuditService.js"
import type { ApprovalGateService } from "./ApprovalGateService.js"
import type { DraftService } from "./DraftService.js"
import type { ChannelMetricsService } from "./GrowthServices.js"
import { createLogger, errorMessage } from "../logger.js"
import { detectWebsiteMode, resolveWebsiteMode, websiteModeInstruction } from "./websiteMode.js"
import { accessOf, costTierOf, loginTierOf, sortByLoginTier, sortChannelIDsByLoginTier } from "./ChannelCatalogService.js"
import { CATEGORY_LABELS_ES, GOAL_LABELS_ES, classifyPromotion, targetNameOf } from "./promotionTarget.js"

const promotionLog = createLogger("promotion")

export type FinisherAction = "push" | "closing" | "done" | "wait"

export interface FinisherDecisionInput {
  outcomeCount: number
  attempts: number
  closingSent: boolean
  lastAssistantText: string
}

export const MAX_FINISHER_PUSHES = 3

export function wantsUserInput(text: string): boolean {
  if (!text) return false
  if (text.includes("medfex-login")) return true
  const mentionsEmail = /(e-?mail|correo)/i.test(text)
  const asksEmail = mentionsEmail && /(¿|si me (pasas|das|proporcionas|suministras)|me (pasas|das|proporcionas) (un|tu|el)|necesito[^.\n]{0,40}(e-?mail|correo)|(e-?mail|correo)[^.\n]{0,40}necesito|p[aá]same[^.\n]{0,40}(e-?mail|correo)|cu[aá]l es tu (e-?mail|correo)|falta[^.\n]{0,40}(e-?mail|correo))/i.test(text)
  const asksLogin = /inicia sesi[oó]n|iniciar sesi[oó]n/i.test(text) && /(¿|\?|necesito|cuando|una vez|av[ií]same)/i.test(text)
  return asksEmail || asksLogin
}

export function decideFinisherAction(input: FinisherDecisionInput): FinisherAction {
  if (input.outcomeCount > 0) return input.closingSent ? "done" : "closing"
  if (wantsUserInput(input.lastAssistantText)) return "wait"
  if (input.attempts < MAX_FINISHER_PUSHES) return "push"
  return input.closingSent ? "done" : "closing"
}

export function extractUrls(text: string): string[] {
  const found = text.match(/https?:\/\/[^\s"'<>\])}]+/g) ?? []
  return [...new Set(found.map((url) => url.replace(/[.,;:]+$/, "")))]
}

export function isOutcomeUrl(rawUrl: string, targetUrl?: string): boolean {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return false
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false
  if (/^\/(submit[a-z-]*|login|signup|sign-in|sign-up|signin|register|auth)(?=[/?#.]|$)/i.test(url.pathname)) return false
  if (url.pathname.includes("/blob/") || url.pathname.includes("/tree/")) return false
  if (targetUrl) {
    try {
      const target = new URL(targetUrl)
      if (url.origin === target.origin && url.pathname === target.pathname) return false
    } catch {}
  }
  return true
}

export function sectionAfterHeading(text: string, headingPattern: RegExp): string {
  const lines = text.split("\n")
  const start = lines.findIndex((line) => headingPattern.test(line))
  if (start < 0) return ""
  const rest: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (/^##\s+/.test(line)) break
    rest.push(line)
  }
  return rest.join("\n")
}

export function collectOutcomeUrls(workspaceDir: string, targetUrl?: string): string[] {
  const urls = new Set<string>()
  const draftsDir = join(workspaceDir, "drafts")
  if (existsSync(draftsDir)) {
    for (const file of readdirSync(draftsDir)) {
      if (!file.endsWith(".md")) continue
      const content = readFileSync(join(draftsDir, file), "utf8")
      const section = sectionAfterHeading(content, /^##\s*URL\s+p[uú]blica/i) || content
      for (const url of extractUrls(section)) if (isOutcomeUrl(url, targetUrl)) urls.add(url)
    }
  }
  const resumenPath = join(workspaceDir, "RESUMEN.md")
  if (existsSync(resumenPath)) {
    const content = readFileSync(resumenPath, "utf8")
    const section = sectionAfterHeading(content, /^##\s*Publicaciones/i)
    for (const url of extractUrls(section)) if (isOutcomeUrl(url, targetUrl)) urls.add(url)
  }
  return [...urls]
}

interface FinisherState {
  attempts: number
  closingSent: boolean
  running: boolean
}

export class PromotionService {
  constructor(private readonly deps: {
    config: BackendConfig
    hosts: OpenCodeHostService
    sessions: SessionService
    mcp: McpService
    browser: BrowserService
    computerUse: ComputerUseService
    workspaces: WorkspaceService
    campaignsStore: CampaignStore
    channels: ChannelCatalogService
    drafts: DraftService
    approvals: ApprovalGateService
    audit: AuditService
    metrics?: ChannelMetricsService
    schedules?: { list: (campaignID?: string) => ScheduledJob[]; cancel: (jobID: string) => ScheduledJob }
    fetchOutcomeUrl?: (url: string) => Promise<boolean>
  }) {}

  private readonly finisherStates = new Map<string, FinisherState>()
  private readonly computerUseEnabledWorkspaces = new Set<string>()

  static readonly AGENT = "promoter"

  async startCampaign(input: PromotionInput): Promise<Campaign> {
    input.websiteMode = resolveWebsiteMode(input)
    promotionLog.info(`startCampaign: nombre=${targetNameOf(input) ?? "sin nombre"} categoría=${classifyPromotion(input).category} objetivo=${classifyPromotion(input).goal} autónoma=${input.autonomous !== false} recursos=${input.resources?.length ?? 0} canalesPedidos=${input.channelIDs?.join(",") || "auto"} websiteMode=${input.websiteMode}`)
    const campaign = this.deps.workspaces.createWorkspace(input)
    promotionLog.info(`campaña ${campaign.id} (${campaign.slug}) creada en ${campaign.workspaceDir}`)
    this.deps.campaignsStore.save(campaign)
    const recommended = this.deps.channels.recommend(input, 12).map((c) => c.id)
    const channelIDs = sortChannelIDsByLoginTier(input.channelIDs?.length ? input.channelIDs : recommended, (id) => this.deps.channels.get(id))
    campaign.channelIDs = channelIDs
    promotionLog.info(`campaña ${campaign.id}: canales elegidos ${channelIDs.join(", ")}`)
    this.deps.campaignsStore.update(campaign.id, { channelIDs })

    await this.enableComputerUseMcp(campaign)

    const session = await this.deps.sessions.create({
      directory: campaign.workspaceDir,
      title: `Promoción: ${targetNameOf(input) ?? campaign.slug}`,
      agent: PromotionService.AGENT,
      model: this.deps.config.defaultModel
        ? (() => { const [providerID, ...rest] = this.deps.config.defaultModel.split("/"); return { providerID, id: rest.join("/") } })()
        : undefined,
      metadata: { campaignID: campaign.id },
    })
    promotionLog.info(`campaña ${campaign.id}: sesión ${session.id} creada con el agente ${PromotionService.AGENT}`)
    const withSession = this.deps.campaignsStore.update(campaign.id, { sessionID: session.id, status: "researching" })
    await this.waitForPromoter(campaign.workspaceDir)
    this.deps.audit.record({ campaignID: campaign.id, sessionID: session.id, action: "campaign.started", detail: { channels: channelIDs, workspace: campaign.workspaceDir, autonomous: input.autonomous !== false, websiteMode: input.websiteMode } })
    if (input.autonomous !== false) {
      promotionLog.info(`campaña ${campaign.id}: arrancando en autónomo, envío el kickoff al promoter`)
      try {
        await this.promptCampaign(campaign.id)
      } catch (err) {
        promotionLog.error(`campaña ${campaign.id}: el kickoff inicial falló, pero la campaña y su sesión ya están guardadas; se puede reenviar desde el chat`, errorMessage(err))
        this.deps.audit.record({ campaignID: campaign.id, sessionID: session.id, action: "campaign.kickoff_failed", detail: { error: errorMessage(err) } })
      }
    } else {
      promotionLog.info(`campaña ${campaign.id}: modo con revisión manual, espero aprobación antes de dar el kickoff`)
    }
    return withSession
  }

  private async enableComputerUseMcp(campaign: Campaign): Promise<void> {
    if (!this.deps.mcp || !this.deps.computerUse) return
    if (this.computerUseEnabledWorkspaces.has(campaign.workspaceDir)) return
    try {
      if (typeof this.deps.computerUse.stopRequested === "function" && this.deps.computerUse.stopRequested()) {
        promotionLog.warn(`campaña ${campaign.id}: hay un archivo stop de Computer Use; no habilito el escritorio en esta campaña`)
        this.deps.audit.record({ campaignID: campaign.id, action: "computer_use.stop_requested", detail: {} })
        return
      }
      this.deps.workspaces.installTemplate(campaign.workspaceDir)
      const launcher = await this.deps.computerUse.ensureInstalled()
      if (!launcher?.command.length) {
        const cu = await this.deps.computerUse.check()
        promotionLog.warn(`campaña ${campaign.id}: Computer Use no disponible en esta máquina (${cu.detail}); la campaña sigue sin escritorio`)
        return
      }
      const cu = await this.deps.computerUse.check()
      try {
        await this.deps.mcp.remove("computer-use", campaign.workspaceDir)
      } catch {
        promotionLog.debug(`campaña ${campaign.id}: sin servidor legacy computer-use que retirar en este workspace`)
      }
      await this.deps.mcp.add("cua-driver", {
        command: [...launcher.command, "mcp"],
        codemode: false,
        environment: { CUA_DRIVER_RS_TELEMETRY_ENABLED: "0", CUA_DRIVER_RS_ENABLE_WAYLAND: "1" },
      }, campaign.workspaceDir)
      this.computerUseEnabledWorkspaces.add(campaign.workspaceDir)
      promotionLog.info(`campaña ${campaign.id}: MCP cua-driver habilitado vía ${launcher.via} (${launcher.command.join(" ")}) doctorOk=${cu.doctorOk}`)
      this.deps.audit.record({ campaignID: campaign.id, action: "computer_use.enabled", detail: { via: launcher.via ?? null, doctorOk: cu.doctorOk, command: launcher.command.join(" ") } })
    } catch (err) {
      promotionLog.warn(`campaña ${campaign.id}: no se pudo habilitar el MCP cua-driver; sigo la campaña sin escritorio`, errorMessage(err))
    }
  }

  buildKickoffPrompt(campaign: Campaign): string {
    const websiteMode = resolveWebsiteMode(campaign.input)
    const profile = classifyPromotion(campaign.input ?? ({ prompt: "" } as PromotionInput))
    const landingExample = websiteMode === "create" ? "», «Tu página ya está en vivo en Netlify: <url>" : ""
    const tierLabel = (tier: string) => tier === "none" ? "sin cuenta" : tier === "user-login" ? "sesión de la persona (solo al final)" : "cuenta del producto (la crea la app)"
    const channels = sortByLoginTier(campaign.channelIDs.map((id) => this.deps.channels.get(id)).filter((c): c is PromotionChannel => Boolean(c)))
      .map((c) => `- [${tierLabel(loginTierOf(c))}] ${c.name} (${c.id}, ${c.kind}, vía ${c.automation}, acceso ${accessOf(c)}/coste ${costTierOf(c)}, riesgo ${c.riskLevel})${c.categories?.length ? ` [categorías: ${c.categories.join(", ")}]` : ""}${c.goals?.length ? ` [objetivos: ${c.goals.join(", ")}]` : ""}: ${c.notes}`)
      .join("\n")
    return [
      `Trabaja en la campaña ${campaign.id}. Lee primero brief.md y resources/.`,
      "Carga las skills: app-promoter, channel-research, human-copy-es (o human-copy-en según el idioma del brief), community-posting, browser-publishing.",
      "",
      `QUÉ SE PROMOCIONA AQUÍ: categoría=${profile.category} (${CATEGORY_LABELS_ES[profile.category]}); objetivo=${profile.goal} (${GOAL_LABELS_ES[profile.goal]}). Esto puede ser una app, un producto a la venta, un servicio, un perfil freelance o creador, un negocio local, un curso, un inmueble, un evento, una vacante o algo a medida que no encaja en ninguna categoría: trabaja sobre el objetivo declarado y el enlace principal del brief, y nunca fuerces a tratarlo como una app de software si no lo es.`,
      "",
      "AUTORIZACIÓN TOTAL: la instrucción inicial de la persona autoriza esta campaña completa sin pedir aprobación por borrador. Actúa por tu cuenta hasta publicar y verificar.",
      "",
      websiteModeInstruction(websiteMode),
      "",
      `LA PERSONA SOLO VE UN CHAT: no hay paneles, pestañas ni ajustes para ella; todo ocurre en esta conversación. Cada vez que completes algo, escribe en el chat un mensaje corto y llano, en primera persona, con el resultado: «Publiqué tu oferta en Product Hunt: <url>», «Subí tu app a DevHunt: <url>», «Creé tu cuenta en DevHunt como …${landingExample}». Nada de nombres de herramientas, comandos ni jerga técnica en el chat.`,
      "Si necesitas que la persona inicie sesión (una cuenta que es suya, el OAuth de una plataforma de hosting, un login que el navegador no puede resolver por ti), PARA ese canal, escribe en el chat un mensaje breve explicando para qué y seguido EXACTAMENTE de este bloque (la app lo convierte en un botón que abre el login; al pulsar «Ya inicié sesión, continuar» recibirás un mensaje en esta misma sesión):",
      "```medfex-login",
      `{"platform":"netlify","reason":"Necesito tu sesión en Netlify para publicar tu página"}`,
      "```",
      "Recuerda el orden por fases de abajo: ningún bloque de login antes de completar la Fase 1. Usa \"platform\" con netlify|vercel|wix para esas plataformas (la app resuelve sola la URL de acceso). Para cualquier otro sitio añade también \"url\" con su página de login y un \"title\" llano (ej. «Inicia sesión en Product Hunt»). Nunca le digas que vaya a ajustes, conectores o ninguna otra pantalla: esas pantallas no existen para ella. Tras el bloque, sigue con el resto de canales y espera su aviso para el bloqueado. Si arriba la página web está desactivada (modo none/existing), nunca emitas ese bloque para una plataforma de hosting: no hay web que publicar.",
      "",
      "ORDEN POR FASES — MENOS CLICS PARA LA PERSONA (obligatorio, por encima del orden en que se te ocurra):",
      "FASE 1 — CERO CLICS: publica primero TODO lo que no necesita a la persona: los canales marcados [sin cuenta] y [cuenta del producto], creando tú las cuentas del producto con el email del brief cuando hagan falta. Ve canal a canal publicando y verificando hasta agotar la Fase 1 (publicado o bloqueado documentado en RESUMEN.md). Durante la Fase 1 está prohibido emitir bloques medfex-login y prohibido pedirle a la persona que inicie sesión en nada. Si un formulario exige el email de contacto del producto y el brief no lo trae, pídele ese email a la persona en UN mensaje corto y llano del chat (sin bloque medfex-login: es un dato necesario para publicar, no una sesión) y sigue con el resto de canales mientras responde; en cuanto te lo dé, crea las cuentas del producto con ese email, regístralas en .accounts.json y publica. Nunca inventes un email.",
      "FASE 2 — SESIÓN DE LA PERSONA, SOLO AL FINAL: cuando la Fase 1 esté completa, si quedan canales que exigen su cuenta personal u OAuth, envía entonces UN solo mensaje agrupando esos inicios de sesión (un bloque medfex-login por plataforma que lo necesite) y explicando que el resto ya está publicado. Nunca pidas sesión al principio de la campaña ni intercalada entre canales que la app puede publicar sola. Las cuentas del producto que creas tú no son «iniciar sesión»: no cuentan para la Fase 2.",
      "",
      `Objetivo: ${GOAL_LABELS_ES[profile.goal]} con lo que se promociona en esta campaña, ejecutando la promoción canal por canal, de principio a fin:`,
      "1. Perfila la oferta (enlace principal, web/repo/perfil si existe, qué es u ofrece, para quién, ubicación, precio/servicios/disponibilidad solo si están en el brief) y completa la ficha sin inventar datos.",
      "2. Investiga canales, elige los mejores para ESTE objetivo y ESTA categoría (los preseleccionados son el punto de partida, puedes añadir más: directorios del nicho o del país, marketplaces, comunidades y plataformas donde tu público ya busca esto) y verifica sus reglas y su acceso real (sin cuenta, cuenta gratis, pago, envío manual o API).",
      "3. Crea los assets que falten: imágenes (herramienta de generación de imagen si tu modelo la tiene, fotos del producto/servicio o capturas reales de la web/tienda/perfil/app), y video corto si el modelo/herramientas lo permiten (generación de video o grabar el producto/servicio/flujo con Computer Use). Guárdalos en resources/ y úsalos en los posts.",
      "4. Crea las cuentas del producto/negocio/perfil donde haga falta (con la identidad del brief: nombre y email de contacto si viene dado), registra cada una en .accounts.json (o vía API de la campaña) y reutilízalas. Nunca crees identidades personales falsas ni cuentas de otras personas.",
      "5. Redacta un texto distinto y humano por canal (skills de copy; CTA acorde al objetivo: contratar, reservar, comprar, seguir el canal, apuntarse…) y PUBLICA directamente: primero navegador/MCPs de publicación, Computer Use solo si el navegador no llega. Sube los assets generados en cada post.",
      "6. Verifica cada publicación (URL/captura) y responde los primeros comentarios. No digas «publicado» si no se publicó de verdad. Actualiza RESUMEN.md con todo: ficha, canales, cuentas creadas, URLs publicadas y cualquier bloqueo técnico. Tu turno no termina con una lista de bloqueos en el chat: lo bloqueado va a RESUMEN.md y tu mensaje final lista SOLO éxitos verificados con su URL («Publiqué/Envié tu oferta en X: <url>»). La app revisa tu turno al terminar: si no hay nada verificado, te pedirá seguir trabajando en esta misma sesión hasta conseguirlo o agotar los canales sin cuenta.",
      "",
      "Canales preseleccionados:",
      channels || "- (ninguno preseleccionado: recomienda con channel-research)",
      "",
      "Entregables por canal en drafts/<channel-id>.md: título, cuerpo publicado, CTA, URL pública y notas (hora, cuenta usada).",
      "Reglas duras: cero spam copiado entre sitios; cada texto suena a persona que construyó esto (nada de '¡Descubre el revolucionario…!'); respeta las reglas anti-spam de cada comunidad; nunca resuelvas captchas/2FA ni escribas credenciales ajenas — si un sitio te bloquea técnicamente, regístralo en RESUMEN.md y sigue con el resto de canales.",
      "Si un canal necesita algo que no tienes (pago, verificación manual imposible), déjalo documentado y continúa: el objetivo es una campaña completa, no un solo canal perfecto.",
    ].join("\n")
  }

  async promptCampaign(campaignID: string, extraText?: string, attachments?: AppResource[]): Promise<{ sessionID: string }> {
    const campaign = this.deps.campaignsStore.get(campaignID)
    if (!campaign.sessionID) throw badRequest("La campaña no tiene sesión; créala con startCampaign")
    await this.enableComputerUseMcp(campaign)
    const saved = attachments?.length ? this.deps.workspaces.saveAttachments(campaign, attachments) : []
    const baseText = extraText ?? this.buildKickoffPrompt(campaign)
    const attachmentNote = saved.length
      ? `\n\nLa persona adjuntó archivos en el chat, guardados en ${saved.join(", ")}. Revísalos (lee las imágenes y los textos) y úsalos en la campaña.`
      : ""
    const text = `${baseText}${attachmentNote}`
    const promptFiles: PromptFileInput[] = []
    for (const [i, att] of (attachments ?? []).entries()) {
      const mime = att.mime ?? ""
      const isImage = att.kind === "image" || mime.startsWith("image/")
      const isPdf = mime === "application/pdf"
      if ((!isImage && !isPdf) || !att.base64) continue
      const effectiveMime = mime || "image/png"
      const savedName = saved[i]?.split("/").pop() ?? att.path?.split(/[\\/]/).pop() ?? `adjunto-${i + 1}`
      promptFiles.push({ uri: `data:${effectiveMime};base64,${att.base64}`, name: savedName, source: { type: "inline" } })
    }
    const detectedWebsiteMode = extraText ? detectWebsiteMode(extraText) : undefined
    const websiteModeChanged = detectedWebsiteMode && detectedWebsiteMode !== resolveWebsiteMode(campaign.input)
    if (websiteModeChanged) {
      this.deps.campaignsStore.updateInput(campaignID, { websiteMode: detectedWebsiteMode })
      promotionLog.info(`la persona cambió la página web en el chat de la campaña ${campaignID}: websiteMode -> ${detectedWebsiteMode}`)
    }
    const internalMetadata = extraText ? undefined : { medfexInternal: true, origin: "medfex-internal" }
    promotionLog.info(`promptCampaign campaña=${campaignID} sesión=${campaign.sessionID} tipo=${extraText ? "mensaje libre" : "kickoff interno"} texto=${text.length} chars adjuntos=${saved.length} multimodales=${promptFiles.length} (${promptFiles.map((f) => f.name).join(", ")}) websiteMode=${detectedWebsiteMode ?? campaign.input.websiteMode ?? "sin definir"}`)
    try {
      await this.deps.sessions.prompt(campaign.sessionID, { text, files: promptFiles.length ? promptFiles : undefined, skills: [{ id: "app-promoter" }, { id: "channel-research" }], metadata: internalMetadata })
    } catch (err) {
      if (!promptFiles.length || !/could not be decoded|InvalidRequest/i.test(errorMessage(err))) throw err
      promotionLog.warn(`el host no pudo decodificar una imagen adjunta en campaña ${campaignID}; reintento el prompt sin archivos multimodales (los archivos quedan guardados en disco)`, errorMessage(err))
      await this.deps.sessions.prompt(campaign.sessionID, { text, skills: [{ id: "app-promoter" }, { id: "channel-research" }], metadata: internalMetadata })
    }
    if (websiteModeChanged && detectedWebsiteMode) {
      const reminder = detectedWebsiteMode === "create"
        ? "Nota interna de la app para el agente (la persona no la ve): la persona acaba de pedir crear una página web para esta campaña. Desde ahora websiteMode=create en el brief: genera la landing y publícala siguiendo la skill landing-and-connectors."
        : "Nota interna de la app para el agente (la persona no la ve): la persona acaba de decir que NO se cree ningún sitio web nuevo (o que use su enlace actual tal cual). Desde ahora websiteMode=" + detectedWebsiteMode + " en el brief: está prohibido generar/publicar landing y prohibido pedir sesión en Netlify/Vercel/Wix; ignora cualquier skill que te empuje a hacerlo y usa el enlace principal del brief."
      try {
        await this.deps.sessions.synthetic(campaign.sessionID, reminder, "medfex-website-mode")
        promotionLog.info(`recordatorio interno de página web enviado a la sesión ${campaign.sessionID} tras el cambio a ${detectedWebsiteMode}`)
      } catch (err) {
        promotionLog.warn(`no se pudo enviar el recordatorio interno de página web en la campaña ${campaignID}; el mensaje de la persona ya quedó entregado`, errorMessage(err))
      }
    }
    promotionLog.info(`promptCampaign campaña=${campaignID} entregado a la sesión ${campaign.sessionID}`)
    this.deps.audit.record({ campaignID, sessionID: campaign.sessionID, action: "campaign.prompted", detail: { attachments: saved } })
    return { sessionID: campaign.sessionID }
  }

  private finisherStateFor(campaignID: string): FinisherState {
    const existing = this.finisherStates.get(campaignID)
    if (existing) return existing
    const created: FinisherState = { attempts: 0, closingSent: false, running: false }
    this.finisherStates.set(campaignID, created)
    return created
  }

  private targetUrlOf(campaign: Campaign): string | undefined {
    return campaign.input.targetUrl ?? campaign.input.appUrl ?? campaign.input.githubRepo
  }

  private async outcomeUrlAlive(url: string): Promise<boolean> {
    if (this.deps.fetchOutcomeUrl) return this.deps.fetchOutcomeUrl(url)
    try {
      const res = await fetch(url, { method: "GET", headers: { "user-agent": "Medfex campaign verifier" }, signal: AbortSignal.timeout(8_000) })
      try {
        await res.body?.cancel()
      } catch {}
      promotionLog.debug(`verificación de resultado ${url} -> HTTP ${res.status}`)
      return res.status > 0
    } catch (err) {
      promotionLog.debug(`verificación de resultado ${url} sin respuesta`, errorMessage(err))
      return false
    }
  }

  private async verifyOutcomeUrls(candidateUrls: string[]): Promise<string[]> {
    const checked = await Promise.all(candidateUrls.slice(0, 12).map(async (url) => ({ url, alive: await this.outcomeUrlAlive(url) })))
    return checked.filter((entry) => entry.alive).map((entry) => entry.url)
  }

  private buildFinisherPushPrompt(campaign: Campaign, attempt: number): string {
    const tried = new Set(campaign.channelIDs ?? [])
    const untried = this.deps.channels.recommend(campaign.input, 40)
      .filter((channel) => loginTierOf(channel) === "none" && !tried.has(channel.id) && !existsSync(join(campaign.workspaceDir, "drafts", `${channel.id}.md`)))
      .slice(0, 8)
      .map((channel) => `${channel.name} (${channel.id})`)
    return [
      "Nota interna de la app para ti (la persona no ve este mensaje): tu turno terminó y la campaña aún no tiene ninguna publicación verificada. No des la campaña por terminada: sigue trabajando AHORA en esta misma sesión hasta conseguir al menos un resultado publicado o enviado y confirmado por el sitio.",
      untried.length
        ? `Canales sin cuenta de tu categoría que aún no has intentado (del catálogo): ${untried.join(", ")}. Puedes descubrir más con la skill channel-research.`
        : "Canales sin cuenta de tu categoría que aún no has intentado: descúbrelos con la skill channel-research y verifica su acceso real.",
      "Si el bloqueo común es que falta el email de contacto del producto, escribe AHORA en el chat UN mensaje corto y llano pidiendo ese email a la persona («Para publicar en más sitios necesito un email de contacto del producto que sí leas; dime cuál uso»). Es un dato necesario para publicar, no un inicio de sesión: nada de bloque medfex-login por esto. Sigue con el resto de canales mientras responde; en cuanto te lo dé, crea las cuentas del producto con ese email, regístralas en .accounts.json y publica. Nunca inventes un email.",
      "Cada vez que un sitio acepte un envío o publique, escribe en el chat SOLO el éxito, en una línea: «Publiqué tu oferta en X: <url>» o «Envié tu oferta a X para revisión». Deja la URL pública de cada canal en su drafts/<canal-id>.md (sección «URL pública») y todo lo demás en RESUMEN.md.",
      "No termines tu turno con una lista de excusas en el chat: lo bloqueado va a RESUMEN.md. Tu mensaje final lista solo éxitos verificados con URL, o la única pregunta pendiente si de verdad no queda ningún canal enviable hoy.",
      `Empuje automático ${attempt} de ${MAX_FINISHER_PUSHES} de la app: la campaña no se cierra hasta tener un resultado verificado o agotar estos empujes.`,
    ].join("\n")
  }

  private buildFinisherClosingPrompt(_campaign: Campaign, verifiedUrls: string[]): string {
    if (verifiedUrls.length > 0) {
      return [
        "Nota interna de la app para ti (la persona no ve este mensaje): la campaña ya tiene resultados verificados en tus drafts/ y RESUMEN.md. Escribe AHORA tu mensaje final en el chat, corto y llano, con SOLO los éxitos verificados, una línea por canal con su URL («Publiqué tu oferta en X: <url>» o «Envié tu oferta a X para revisión: < url o confirmación>»).",
        "Nada de excusas, nada de «no pude», nada de párrafos de bloqueos en el chat: lo pendiente queda en RESUMEN.md. Si falta el email de contacto para desbloquear más canales y aún no lo pediste en el chat, añádelo como UNA sola línea final y breve.",
        `Resultados que la app verificó que responden: ${verifiedUrls.join(", ")}`,
      ].join("\n")
    }
    return [
      "Nota interna de la app para ti (la persona no ve este mensaje): la app ya te pidió seguir en tres empujes y a esta campaña no le quedó ninguna publicación verificable hoy. Escribe AHORA tu mensaje final en el chat, corto y llano, con SOLO lo que quedó listo y verificado de verdad: borradores por canal en drafts/, assets reales en resources/ y cualquier envío que el sitio haya confirmado, una línea por logro con su archivo o URL.",
      "Nada de excusas ni de «no pude»: lo bloqueado y su motivo concreto quedan en RESUMEN.md. Si el email de contacto del producto sigue sin venir en el brief, termina con UNA sola pregunta breve pidiéndolo, para desbloquear la siguiente tanda.",
    ].join("\n")
  }

  private async sendFinisherPrompt(campaign: Campaign, text: string, tag: string): Promise<void> {
    if (!campaign.sessionID) throw badRequest("La campaña no tiene sesión; el finisher no puede continuar")
    promotionLog.info(`finisher campaña ${campaign.id}: envío empuje "${tag}" a la sesión ${campaign.sessionID}`)
    await this.deps.sessions.prompt(campaign.sessionID, {
      text,
      skills: [{ id: "app-promoter" }, { id: "channel-research" }],
      metadata: { medfexInternal: true, origin: "medfex-internal", finisher: tag },
    })
    this.deps.audit.record({ campaignID: campaign.id, sessionID: campaign.sessionID, action: "campaign.finisher_prompt", detail: { tag } })
  }

  async onTurnSucceeded(sessionID: string): Promise<void> {
    const campaign = this.deps.campaignsStore.findBySessionID(sessionID)
    if (!campaign?.sessionID) return
    if (campaign.input.autonomous === false) return
    if (campaign.status === "done" || campaign.status === "archived" || campaign.status === "failed") return
    const state = this.finisherStateFor(campaign.id)
    if (state.running) return
    state.running = true
    try {
      const result = await this.deps.sessions.messages(campaign.sessionID, {}) as { busy?: boolean; data?: Array<{ role?: string; kind?: string; text?: string; ts?: number }> }
      if (result.busy) {
        promotionLog.debug(`finisher campaña ${campaign.id}: la sesión sigue ocupada, no empujo`)
        return
      }
      const newestFirst = [...(result.data ?? [])].sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0))
      const lastAssistantText = newestFirst.find((message) => message.role === "assistant" && message.kind === "message" && typeof message.text === "string")?.text ?? ""
      const candidateUrls = collectOutcomeUrls(campaign.workspaceDir, this.targetUrlOf(campaign))
      const verifiedUrls = await this.verifyOutcomeUrls(candidateUrls)
      const action = decideFinisherAction({ outcomeCount: verifiedUrls.length, attempts: state.attempts, closingSent: state.closingSent, lastAssistantText })
      promotionLog.info(`finisher campaña ${campaign.id}: acción=${action} resultadosVerificados=${verifiedUrls.length} intentos=${state.attempts} cierreEnviado=${state.closingSent}`)
      if (action === "wait") {
        promotionLog.info(`finisher campaña ${campaign.id}: el agente ya pidió un dato a la persona (email o sesión); espero su respuesta en el chat sin empujar`)
        return
      }
      if (action === "done") {
        this.deps.campaignsStore.update(campaign.id, { status: "done" })
        this.deps.audit.record({ campaignID: campaign.id, sessionID: campaign.sessionID, action: "campaign.completed", detail: { verifiedOutcomes: verifiedUrls.length, attempts: state.attempts } })
        promotionLog.info(`finisher campaña ${campaign.id}: campaña terminada con ${verifiedUrls.length} resultado(s) verificado(s)`)
        this.finisherStates.delete(campaign.id)
        return
      }
      if (action === "closing") {
        state.closingSent = true
        await this.sendFinisherPrompt(campaign, this.buildFinisherClosingPrompt(campaign, verifiedUrls), "medfex-finisher-closing")
        return
      }
      state.attempts += 1
      await this.sendFinisherPrompt(campaign, this.buildFinisherPushPrompt(campaign, state.attempts), "medfex-finisher-push")
    } finally {
      state.running = false
    }
  }

  async deleteCampaign(campaignID: string): Promise<{ ok: true; id: string }> {
    const campaign = this.deps.campaignsStore.get(campaignID)
    this.finisherStates.delete(campaignID)
    this.computerUseEnabledWorkspaces.delete(campaign.workspaceDir)
    promotionLog.info(`borrando campaña ${campaignID} (${campaign.slug}) sesión=${campaign.sessionID ?? "sin sesión"} carpeta=${campaign.workspaceDir}`)
    if (campaign.sessionID) {
      try {
        await this.deps.sessions.remove(campaign.sessionID)
        promotionLog.info(`sesión ${campaign.sessionID} de la campaña ${campaignID} eliminada`)
      } catch (err) {
        promotionLog.warn(`no se pudo eliminar la sesión ${campaign.sessionID} de la campaña ${campaignID}; sigo borrando la campaña`, errorMessage(err))
      }
    }
    if (this.deps.schedules) {
      for (const job of this.deps.schedules.list(campaignID)) {
        if (job.status !== "pending") continue
        try {
          this.deps.schedules.cancel(job.id)
          promotionLog.info(`tarea ${job.id} (${job.kind}) de la campaña ${campaignID} cancelada al borrar`)
        } catch (err) {
          promotionLog.warn(`no se pudo cancelar la tarea ${job.id} de la campaña ${campaignID}`, errorMessage(err))
        }
      }
    }
    this.deps.campaignsStore.delete(campaignID)
    this.deps.audit.record({ campaignID, sessionID: campaign.sessionID, action: "campaign.deleted", detail: { slug: campaign.slug } })
    promotionLog.info(`campaña ${campaignID} borrada por completo`)
    return { ok: true, id: campaignID }
  }

  async approveDraftForPublish(campaignID: string, draftID: string): Promise<{ draftId: string; sessionID: string }> {
    promotionLog.info(`approveDraftForPublish campaña=${campaignID} borrador=${draftID}`)
    const campaign = this.deps.campaignsStore.get(campaignID)
    const draft = this.deps.drafts.get(campaignID, draftID)
    if (!campaign.sessionID) throw notFound(`Sesión de la campaña ${campaignID}`)
    const previousStatus = draft.status
    promotionLog.info(`borrador ${draftID} es de ${draft.channelID} ("${draft.title}"): lo marco aprobado y ordeno publicar`)
    this.deps.drafts.update(campaignID, draftID, { status: "approved" })
    this.deps.audit.record({ campaignID, sessionID: campaign.sessionID, action: "draft.approved", detail: { draftID, channelID: draft.channelID } })
    try {
      await this.deps.sessions.prompt(campaign.sessionID, {
        text: [
          `Publica ya el borrador ${draftID} para ${draft.channelID} (“${draft.title}”) siguiendo la campaña autónoma.`,
          "Publica exactamente ese texto (con sus assets) y verifica el alta.",
          "Si el sitio te bloquea técnicamente (captcha/2FA/pago), regístralo en RESUMEN.md y sigue con el resto.",
          "Al publicar, actualiza el borrador a published y escribe la URL en drafts/ y en RESUMEN.md.",
        ].join("\n"),
        metadata: { medfexInternal: true, origin: "medfex-internal" },
      })
    } catch (err) {
      promotionLog.error(`no se pudo ordenar la publicación del borrador ${draftID}; revierto su estado a "${previousStatus}"`, errorMessage(err))
      try {
        this.deps.drafts.update(campaignID, draftID, { status: previousStatus })
      } catch (revertErr) {
        promotionLog.error(`tampoco se pudo revertir el estado del borrador ${draftID} (queda approved y habrá que revisarlo)`, errorMessage(revertErr))
      }
      this.deps.audit.record({ campaignID, sessionID: campaign.sessionID, action: "draft.approve_failed", detail: { draftID, channelID: draft.channelID, error: errorMessage(err) } })
      throw err
    }
    return { draftId: draftID, sessionID: campaign.sessionID }
  }

  private async waitForPromoter(directory: string): Promise<void> {
    promotionLog.debug(`esperando a que el Location ${directory} exponga al agente ${PromotionService.AGENT}`)
    const startedAt = Date.now()
    let delayMs = 500
    for (let attempt = 1; ; attempt++) {
      try {
        const host = await this.deps.hosts.ensure()
        const out = await host.agent.list({ location: { directory } })
        if ((out.data ?? []).some((a: { id?: string }) => a.id === PromotionService.AGENT)) {
          promotionLog.info(`agente ${PromotionService.AGENT} visible en ${directory} tras ${attempt} intento(s)`)
          return
        }
      } catch (err) {
        promotionLog.debug(`Location aún cargando en ${directory} (intento ${attempt})`, errorMessage(err))
      }
      if (Date.now() - startedAt >= 60_000) break
      await new Promise((r) => setTimeout(r, delayMs))
      delayMs = Math.min(delayMs * 2, 2_000)
    }
    throw new Error(`el agente ${PromotionService.AGENT} no apareció en ${directory} tras 60s de espera`)
  }

  async toolchain(campaignID?: string): Promise<ToolchainReport> {
    const campaign = campaignID ? this.deps.campaignsStore.find(campaignID) : null
    const [browser, computerUse] = await Promise.all([this.deps.browser.check(), this.deps.computerUse.check()])
    let mcpServers: ToolchainReport["mcpServers"] = []
    let mcpError: string | undefined
    try {
      const mcpOut = await this.deps.mcp.list(campaign?.workspaceDir)
      mcpServers = (mcpOut.data ?? []).map((m: any) => ({ name: m.name ?? "?", status: typeof m.status === "string" ? m.status : (m.status?.status ?? m.status?.type ?? "unknown") }))
    } catch (err) {
      mcpError = errorMessage(err)
      promotionLog.warn("toolchain: no se pudo listar los MCPs (devuelvo la lista vacía con mcpError explícito)", mcpError)
    }
    return { browser, computerUse, mcpServers, ...(mcpError ? { mcpError } : {}) }
  }

  recommendChannels(input: PromotionInput, limit = 6) {
    if (!Number.isFinite(limit) || limit <= 0) limit = 6
    limit = Math.min(Math.floor(limit), 50)
    const scored = this.deps.channels.recommend(input, Math.max(limit * 3, limit))
    const withMetrics = scored.map((c) => ({ ...c, score: c.score + (this.deps.metrics?.boostFor(c.id) ?? 0) }))
    return withMetrics.sort((a, b) => b.score - a.score).slice(0, limit)
  }
}
