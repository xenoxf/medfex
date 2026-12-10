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

/**
 * Orquestador del caso de uso "promociona mi app".
 * Flujo: input humano -> workspace+brief -> sesión OpenCode (agente promoter)
 *        -> investigación -> borradores -> aprobación humana -> publicación asistida.
 * Este servicio no escribe posts: eso lo hace el agente dentro de OpenCode,
 * con skills/MCPs y con el approval gate por delante.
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
  }) {}

  /** Agente por defecto de las campañas (definido en .opencode/agents/promoter.md). */
  static readonly AGENT = "promoter"

  /** Permisos de sesión: investigar/redactar libre; navegador, escritorio y shell siempre preguntan. */
  sessionPermissions() {
    return [
      { action: "websearch", resource: "*", effect: "allow" as const },
      { action: "webfetch", resource: "*", effect: "allow" as const },
      { action: "skill", resource: "*", effect: "allow" as const },
      { action: "read", resource: "*", effect: "allow" as const },
      { action: "edit", resource: "drafts/**", effect: "allow" as const },
      { action: "edit", resource: "RESUMEN.md", effect: "allow" as const },
      { action: "edit", resource: "*", effect: "ask" as const },
      { action: "playwright_*", resource: "*", effect: "ask" as const },
      { action: "browser_*", resource: "*", effect: "ask" as const },
      { action: "open-computer-use_*", resource: "*", effect: "ask" as const },
      { action: "computer-use_*", resource: "*", effect: "ask" as const },
      { action: "shell", resource: "*", effect: "ask" as const },
    ]
  }

  async startCampaign(input: PromotionInput): Promise<Campaign> {
    const campaign = this.deps.workspaces.createWorkspace(input)
    this.deps.campaignsStore.save(campaign)
    const recommended = this.deps.channels.recommend(input, 6).map((c) => c.id)
    const channelIDs = input.channelIDs?.length ? input.channelIDs : recommended
    campaign.channelIDs = channelIDs
    this.deps.campaignsStore.update(campaign.id, { channelIDs })

    // La plantilla .opencode ya está en el workspace; recarga el Location para que existan promoter/skills/MCPs.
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
    await this.deps.hosts.reloadLocation(campaign.workspaceDir)
    await this.waitForPromoter(campaign.workspaceDir)
    const withSession = this.deps.campaignsStore.update(campaign.id, { sessionID: session.id, status: "researching" })
    this.deps.audit.record({ campaignID: campaign.id, sessionID: session.id, action: "campaign.started", detail: { channels: channelIDs, workspace: campaign.workspaceDir } })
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
      "Carga las skills: app-promoter, channel-research, human-copy-es (o human-copy-en según el idioma del brief), community-posting.",
      "",
      "Objetivo: conseguir los primeros usuarios reales de esta app preparando su promoción canal por canal.",
      "",
      "Canales preseleccionados (puedes proponer otros investigando, pero no abras canales nuevos sin avisar):",
      channels || "- (ninguno preseleccionado: recomienda con channel-research)",
      "",
      "Entregables en drafts/<channel-id>.md por canal: título, cuerpo listo para pegar, CTA y notas de publicación (hora, cuenta necesaria, reglas del sitio).",
      "Reglas duras: CERO publicar sin aprobación de la persona; cero cuentas falsas; cero spam copiado entre sitios; cada texto suena a persona que construyó esto (nada de '¡Descubre el revolucionario…!').",
      "Si un canal necesita sesión iniciada, usa primero el navegador (Playwright) y solo si no llega, Computer Use. Para en cualquier login que pida datos que no tengas: avísame y deja el borrador listo.",
      "Termina actualizando RESUMEN.md con: qué investigaste, borradores creados, y qué debe aprobar la persona para publicar cada uno.",
    ].join("\n")
  }

  async promptCampaign(campaignID: string, extraText?: string): Promise<{ sessionID: string }> {
    const campaign = this.deps.campaignsStore.get(campaignID)
    if (!campaign.sessionID) throw badRequest("La campaña no tiene sesión; créala con startCampaign")
    const text = extraText ?? this.buildKickoffPrompt(campaign)
    await this.deps.sessions.prompt(campaign.sessionID, { text, skills: [{ id: "app-promoter" }, { id: "channel-research" }] })
    this.deps.audit.record({ campaignID, sessionID: campaign.sessionID, action: "campaign.prompted" })
    return { sessionID: campaign.sessionID }
  }

  /**
   * Aprueba un borrador para publicar. No publica nada por sí mismo:
   * marca el borrador y le dice al agente (sesión) que ejecute ese alta,
   * pasando por el approval gate de OpenCode en el momento del submit.
   */
  async approveDraftForPublish(campaignID: string, draftID: string): Promise<{ draftId: string; sessionID: string }> {
    const campaign = this.deps.campaignsStore.get(campaignID)
    const draft = this.deps.drafts.get(campaignID, draftID)
    this.deps.drafts.update(campaignID, draftID, { status: "approved" })
    this.deps.audit.record({ campaignID, sessionID: campaign.sessionID, action: "draft.approved", detail: { draftID, channelID: draft.channelID } })
    if (!campaign.sessionID) throw notFound(`Sesión de la campaña ${campaignID}`)
    await this.deps.sessions.prompt(campaign.sessionID, {
      text: [
        `La persona APROBÓ el borrador ${draftID} para ${draft.channelID} (“${draft.title}”).`,
        "Publica exactamente ese texto con la aprobación del permiso que te pedirá OpenCode.",
        "Si el canal aparece como riesgo alto o el sitio pide verificación/captcha, DETENTE y deja el borrador listo para que lo pegue una persona.",
        "Al publicar, actualiza el borrador a published y escribe la URL en drafts/ y en RESUMEN.md.",
      ].join("\n"),
    })
    return { draftId: draftID, sessionID: campaign.sessionID }
  }

  /** Polling acotado hasta que el Location expone al agente promoter. */
  private async waitForPromoter(directory: string): Promise<void> {
    const host = this.deps.hosts.hostNow()
    for (let attempt = 0; attempt < 30; attempt++) {
      try {
        const out = await host.agent.list({ location: { directory } })
        if ((out.data ?? []).some((a: { id?: string }) => a.id === PromotionService.AGENT)) return
      } catch { /* Location aún cargando: seguir */ }
      await new Promise((r) => setTimeout(r, 500))
    }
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
    return this.deps.channels.recommend(input, limit)
  }
}
