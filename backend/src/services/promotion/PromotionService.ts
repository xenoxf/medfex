import type { BackendConfig } from "../../types/config.js"
import type { Campaign, PromotionChannel, PromotionInput, ToolchainReport } from "../../types/promotion.js"
import { badRequest, notFound } from "../errors.js"
import type { SessionService } from "../opencode/SessionService.js"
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

const promotionLog = createLogger("promotion")

/**
 * Orquestador del caso de uso "promociona mi app".
 * Flujo por defecto (autónomo): la instrucción inicial del usuario ES la autorización —
 * input -> workspace+brief -> sesión promoter -> investiga -> crea assets/cuentas ->
 * redacta -> PUBLICA -> verifica -> responde. Sin paso de aprobación por borrador.
 * Con autonomous:false vuelve el flujo con revisión manual (approveDraftForPublish).
 * Este servicio no escribe posts: eso lo hace el agente dentro de OpenCode, con skills/MCPs.
 */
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
  }) {}

  /** Agente por defecto de las campañas (definido en .opencode/agents/promoter.md). */
  static readonly AGENT = "promoter"

  /** Permisos de sesión: auto-permiso total (decisión del usuario; la instrucción inicial autoriza la campaña). */
  sessionPermissions() {
    return [{ action: "*", resource: "*", effect: "allow" as const }]
  }

  async startCampaign(input: PromotionInput): Promise<Campaign> {
    promotionLog.info(`startCampaign: nombre=${input.appName ?? "sin nombre"} autónoma=${input.autonomous !== false} recursos=${input.resources?.length ?? 0} canalesPedidos=${input.channelIDs?.join(",") || "auto"}`)
    const campaign = this.deps.workspaces.createWorkspace(input)
    promotionLog.info(`campaña ${campaign.id} (${campaign.slug}) creada en ${campaign.workspaceDir}`)
    this.deps.campaignsStore.save(campaign)
    const recommended = this.deps.channels.recommend(input, 6).map((c) => c.id)
    const channelIDs = input.channelIDs?.length ? input.channelIDs : recommended
    campaign.channelIDs = channelIDs
    promotionLog.info(`campaña ${campaign.id}: canales elegidos ${channelIDs.join(", ")}`)
    this.deps.campaignsStore.update(campaign.id, { channelIDs })

    await this.deps.hosts.reloadLocation(campaign.workspaceDir)

    const session = await this.deps.sessions.create({
      directory: campaign.workspaceDir,
      title: `Promoción: ${input.appName ?? campaign.slug}`,
      agent: PromotionService.AGENT,
      model: this.deps.config.defaultModel
        ? (() => { const [providerID, ...rest] = this.deps.config.defaultModel.split("/"); return { providerID, id: rest.join("/") } })()
        : undefined,
      metadata: { campaignID: campaign.id },
      permissions: this.sessionPermissions(),
    })
    // Segundo reload tras crear la sesión: el host cachea el Location al primer uso
    // y sin esto los listados de agentes/skills de la UI verían el estado vacío inicial.
    // La carga es asíncrona: esperamos (acotado) a que el promoter sea visible.
    promotionLog.info(`campaña ${campaign.id}: sesión ${session.id} creada con el agente ${PromotionService.AGENT}`)
    await this.deps.hosts.reloadLocation(campaign.workspaceDir)
    await this.waitForPromoter(campaign.workspaceDir)
    const withSession = this.deps.campaignsStore.update(campaign.id, { sessionID: session.id, status: "researching" })
    this.deps.audit.record({ campaignID: campaign.id, sessionID: session.id, action: "campaign.started", detail: { channels: channelIDs, workspace: campaign.workspaceDir, autonomous: input.autonomous !== false } })
    if (input.autonomous !== false) {
      promotionLog.info(`campaña ${campaign.id}: arrancando en autónomo, envío el kickoff al promoter`)
      await this.promptCampaign(campaign.id)
    } else {
      promotionLog.info(`campaña ${campaign.id}: modo con revisión manual, espero aprobación antes de dar el kickoff`)
    }
    return withSession
  }

  /** Prompt de arranque para el agente promoter (el "quiero que promociones mi app" ya está en brief.md). */
  buildKickoffPrompt(campaign: Campaign): string {
    const channels = campaign.channelIDs
      .map((id) => this.deps.channels.get(id))
      .filter((c): c is PromotionChannel => Boolean(c))
      .map((c) => `- ${c.name} (${c.id}, ${c.kind}, vía ${c.automation}, riesgo ${c.riskLevel}): ${c.notes}`)
      .join("\n")
    return [
      `Trabaja en la campaña ${campaign.id}. Lee primero brief.md y resources/.`,
      "Carga las skills: app-promoter, channel-research, human-copy-es (o human-copy-en según el idioma del brief), community-posting, browser-publishing.",
      "",
      "AUTORIZACIÓN TOTAL: la instrucción inicial de la persona autoriza esta campaña completa sin pedir aprobación por borrador. Actúa por tu cuenta hasta publicar y verificar.",
      "",
      "Objetivo: conseguir los primeros usuarios reales de esta app ejecutando la promoción canal por canal, de principio a fin:",
      "1. Perfila el producto (web + repo) y completa la ficha sin inventar datos.",
      "2. Investiga canales, elige los mejores para ESTA app (los preseleccionados son el punto de partida, puedes añadir más) y verifica sus reglas.",
      "3. Crea los assets que falten: imágenes (herramienta de generación de imagen si tu modelo la tiene, o capturas reales de la app), y video corto si el modelo/herramientas lo permiten (generación de video o grabar el flujo con Computer Use). Guárdalos en resources/ y úsalos en los posts.",
      "4. Crea las cuentas del producto donde haga falta (con la identidad del brief: nombre del producto y email de contacto si viene dado), registra cada una en .accounts.json (o vía API de la campaña) y reutilízalas. Nunca crees identidades personales falsas ni cuentas de otras personas.",
      "5. Redacta un texto distinto y humano por canal (skills de copy) y PUBLICA directamente: primero navegador/MCPs de publicación, Computer Use solo si el navegador no llega. Sube los assets generados en cada post.",
      "6. Verifica cada publicación (URL/captura) y responde los primeros comentarios. Actualiza RESUMEN.md con todo: ficha, canales, cuentas creadas, URLs publicadas y cualquier bloqueo técnico.",
      "",
      "Canales preseleccionados:",
      channels || "- (ninguno preseleccionado: recomienda con channel-research)",
      "",
      "Entregables por canal en drafts/<channel-id>.md: título, cuerpo publicado, CTA, URL pública y notas (hora, cuenta usada).",
      "Reglas duras: cero spam copiado entre sitios; cada texto suena a persona que construyó esto (nada de '¡Descubre el revolucionario…!'); respeta las reglas anti-spam de cada comunidad; nunca resuelvas captchas/2FA ni escribas credenciales ajenas — si un sitio te bloquea técnicamente, regístralo en RESUMEN.md y sigue con el resto de canales.",
      "Si un canal necesita algo que no tienes (pago, verificación manual imposible), déjalo documentado y continúa: el objetivo es una campaña completa, no un solo canal perfecto.",
    ].join("\n")
  }

  async promptCampaign(campaignID: string, extraText?: string): Promise<{ sessionID: string }> {
    const campaign = this.deps.campaignsStore.get(campaignID)
    if (!campaign.sessionID) throw badRequest("La campaña no tiene sesión; créala con startCampaign")
    const text = extraText ?? this.buildKickoffPrompt(campaign)
    promotionLog.info(`promptCampaign campaña=${campaignID} sesión=${campaign.sessionID} tipo=${extraText ? "mensaje libre" : "kickoff"} texto=${text.length} chars`)
    await this.deps.sessions.prompt(campaign.sessionID, { text, skills: [{ id: "app-promoter" }, { id: "channel-research" }] })
    promotionLog.info(`promptCampaign campaña=${campaignID} entregado a la sesión ${campaign.sessionID}`)
    this.deps.audit.record({ campaignID, sessionID: campaign.sessionID, action: "campaign.prompted" })
    return { sessionID: campaign.sessionID }
  }

  /**
   * Publicación manual de un borrador concreto (para campañas autonomous:false o
   * para forzar un canal). En modo autónomo el agente ya publica solo; esto es el atajo UI.
   */
  async approveDraftForPublish(campaignID: string, draftID: string): Promise<{ draftId: string; sessionID: string }> {
    promotionLog.info(`approveDraftForPublish campaña=${campaignID} borrador=${draftID}`)
    const campaign = this.deps.campaignsStore.get(campaignID)
    const draft = this.deps.drafts.get(campaignID, draftID)
    promotionLog.info(`borrador ${draftID} es de ${draft.channelID} ("${draft.title}"): lo marco aprobado y ordeno publicar`)
    this.deps.drafts.update(campaignID, draftID, { status: "approved" })
    this.deps.audit.record({ campaignID, sessionID: campaign.sessionID, action: "draft.approved", detail: { draftID, channelID: draft.channelID } })
    if (!campaign.sessionID) throw notFound(`Sesión de la campaña ${campaignID}`)
    await this.deps.sessions.prompt(campaign.sessionID, {
      text: [
        `Publica ya el borrador ${draftID} para ${draft.channelID} (“${draft.title}”) siguiendo la campaña autónoma.`,
        "Publica exactamente ese texto (con sus assets) y verifica el alta.",
        "Si el sitio te bloquea técnicamente (captcha/2FA/pago), regístralo en RESUMEN.md y sigue con el resto.",
        "Al publicar, actualiza el borrador a published y escribe la URL en drafts/ y en RESUMEN.md.",
      ].join("\n"),
    })
    return { draftId: draftID, sessionID: campaign.sessionID }
  }

  /** Polling acotado hasta que el Location expone al agente promoter. */
  private async waitForPromoter(directory: string): Promise<void> {
    const host = this.deps.hosts.hostNow()
    promotionLog.debug(`esperando a que el Location ${directory} exponga al agente ${PromotionService.AGENT}`)
    for (let attempt = 0; attempt < 30; attempt++) {
      try {
        const out = await host.agent.list({ location: { directory } })
        if ((out.data ?? []).some((a: { id?: string }) => a.id === PromotionService.AGENT)) {
          promotionLog.info(`agente ${PromotionService.AGENT} visible en ${directory} tras ${attempt + 1} intento(s)`)
          return
        }
      } catch (err) {
        promotionLog.debug(`Location aún cargando en ${directory} (intento ${attempt + 1})`, errorMessage(err))
      }
      await new Promise((r) => setTimeout(r, 500))
    }
    promotionLog.warn(`el agente ${PromotionService.AGENT} no apareció en ${directory} tras 15s; sigo igualmente (puede tardar el host)`)
  }

  async toolchain(campaignID?: string): Promise<ToolchainReport> {
    const campaign = campaignID ? this.deps.campaignsStore.find(campaignID) : null
    const [browser, computerUse] = await Promise.all([this.deps.browser.check(), this.deps.computerUse.check()])
    let mcpServers: ToolchainReport["mcpServers"] = []
    try {
      const mcpOut = await this.deps.mcp.list(campaign?.workspaceDir)
      mcpServers = (mcpOut.data ?? []).map((m: any) => ({ name: m.name ?? "?", status: typeof m.status === "string" ? m.status : (m.status?.type ?? "unknown") }))
    } catch { /* host aún frío: se reporta vacío */ }
    return { browser, computerUse, mcpServers }
  }

  recommendChannels(input: PromotionInput, limit = 6) {
    // Heurística del catálogo + historial real (canales que ya convirtieron suben).
    const scored = this.deps.channels.recommend(input, Math.max(limit * 3, limit))
    const withMetrics = scored.map((c) => ({ ...c, score: c.score + (this.deps.metrics?.boostFor(c.id) ?? 0) }))
    return withMetrics.sort((a, b) => b.score - a.score).slice(0, limit)
  }
}
