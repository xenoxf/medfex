import { ConfigService } from "./services/config/ConfigService.js"
import { OpenCodeHostService } from "./services/opencode/OpenCodeHostService.js"
import { SessionService } from "./services/opencode/SessionService.js"
import { EventService } from "./services/opencode/EventService.js"
import { PermissionService } from "./services/opencode/PermissionService.js"
import { AgentService, CommandService, ModelService, OpenCodeConfigService, ProjectService, ProviderService, SkillService } from "./services/opencode/CatalogServices.js"
import { McpService } from "./services/opencode/McpService.js"
import { FileService } from "./services/opencode/FileService.js"
import { FormService, GenerateService, ReferenceService, WebSearchService, WorktreeService } from "./services/opencode/ExtraServices.js"
import { WorkspaceService } from "./services/promotion/WorkspaceService.js"
import { CampaignStore } from "./services/promotion/CampaignStore.js"
import { ChannelCatalogService } from "./services/promotion/ChannelCatalogService.js"
import { DraftService } from "./services/promotion/DraftService.js"
import { AccountService } from "./services/promotion/AccountService.js"
import { AuditService } from "./services/promotion/AuditService.js"
import { ApprovalGateService } from "./services/promotion/ApprovalGateService.js"
import { PromotionService } from "./services/promotion/PromotionService.js"
import { BrowserService } from "./services/browser/BrowserService.js"
import { ComputerUseService } from "./services/computer-use/ComputerUseService.js"
import { ModelFallbackService, modelKey, parseModelFallbackChain, parseModelRef } from "./services/opencode/ModelFallbackService.js"
import { ConnectorService } from "./services/landing/ConnectorService.js"
import { LandingService } from "./services/landing/LandingService.js"
import { NotificationService } from "./services/promotion/NotificationService.js"
import { ScheduleService } from "./services/promotion/ScheduleService.js"
import { AssetPipelineService } from "./services/promotion/AssetPipelineService.js"
import { ReplyInboxService } from "./services/promotion/ReplyInboxService.js"
import { CampaignBudgetService, CatalogFreshnessService, ChannelMetricsService, CopyLibraryService, LibraryService, PublicationRegistryService } from "./services/promotion/GrowthServices.js"
import { VaultService } from "./services/promotion/VaultService.js"
import { DoctorService } from "./services/promotion/DoctorService.js"
import { SttService } from "./services/stt/SttService.js"
import type { BackendConfig } from "./types/config.js"
import { createLogger, errorMessage } from "./services/logger.js"

const containerLog = createLogger("container")

export class AppContainer {
  readonly configService: ConfigService
  readonly config: BackendConfig
  readonly hosts: OpenCodeHostService
  readonly events: EventService
  readonly sessions: SessionService
  readonly permissions: PermissionService
  readonly agents: AgentService
  readonly skills: SkillService
  readonly commands: CommandService
  readonly models: ModelService
  readonly providers: ProviderService
  readonly projects: ProjectService
  readonly opencodeConfig: OpenCodeConfigService
  readonly mcp: McpService
  readonly files: FileService
  readonly worktrees: WorktreeService
  readonly websearch: WebSearchService
  readonly forms: FormService
  readonly generate: GenerateService
  readonly references: ReferenceService
  readonly browser: BrowserService
  readonly computerUse: ComputerUseService
  readonly channels: ChannelCatalogService
  readonly workspaces: WorkspaceService
  readonly campaignsStore: CampaignStore
  readonly drafts: DraftService
  readonly accounts: AccountService
  readonly audit: AuditService
  readonly approvals: ApprovalGateService
  readonly promotion: PromotionService
  readonly connectors: ConnectorService
  readonly landing: LandingService
  readonly notifications: NotificationService
  readonly schedules: ScheduleService
  readonly assets: AssetPipelineService
  readonly replies: ReplyInboxService
  readonly metrics: ChannelMetricsService
  readonly copyLibrary: CopyLibraryService
  readonly publications: PublicationRegistryService
  readonly catalogHealth: CatalogFreshnessService
  readonly budgets: CampaignBudgetService
  readonly library: LibraryService
  readonly vault: VaultService
  readonly doctor: DoctorService
  readonly modelFallbacks: ModelFallbackService
  readonly stt: SttService

  constructor(configOverrides: Partial<BackendConfig> = {}) {
    this.configService = new ConfigService(configOverrides)
    this.config = this.configService.config
    this.hosts = new OpenCodeHostService(this.config)
    this.events = new EventService(this.hosts)
    this.sessions = new SessionService(this.hosts, this.config.autoPermission)
    this.permissions = new PermissionService(this.hosts)
    this.agents = new AgentService(this.hosts)
    this.skills = new SkillService(this.hosts)
    this.commands = new CommandService(this.hosts)
    this.models = new ModelService(this.hosts)
    this.providers = new ProviderService(this.hosts)
    this.projects = new ProjectService(this.hosts)
    this.opencodeConfig = new OpenCodeConfigService(this.hosts)
    this.mcp = new McpService(this.hosts)
    this.files = new FileService(this.hosts)
    this.worktrees = new WorktreeService(this.hosts)
    this.websearch = new WebSearchService(this.hosts)
    this.forms = new FormService(this.hosts)
    this.generate = new GenerateService(this.hosts)
    this.references = new ReferenceService(this.hosts)
    this.browser = new BrowserService()
    this.computerUse = new ComputerUseService()
    this.channels = new ChannelCatalogService()
    this.workspaces = new WorkspaceService(this.config.campaignsDir)
    this.campaignsStore = new CampaignStore(this.config.campaignsDir)
    this.drafts = new DraftService(this.campaignsStore)
    this.vault = new VaultService(this.config.dataDir)
    this.accounts = new AccountService(this.campaignsStore, this.vault)
    this.audit = new AuditService(this.config.dataDir)
    this.approvals = new ApprovalGateService(this.permissions, this.audit, this.config.requireApprovalBeforePublish)
    this.metrics = new ChannelMetricsService(this.config.dataDir)
    this.copyLibrary = new CopyLibraryService(this.config.dataDir)
    this.publications = new PublicationRegistryService(this.config.dataDir)
    this.catalogHealth = new CatalogFreshnessService(this.config.dataDir, this.channels)
    this.budgets = new CampaignBudgetService(this.config.dataDir, this.campaignsStore, this.sessions)
    this.assets = new AssetPipelineService(this.campaignsStore)
    this.replies = new ReplyInboxService(this.campaignsStore, this.generate)
    this.library = new LibraryService(this.campaignsStore, this.accounts, this.metrics, this.publications)
    this.notifications = new NotificationService(this.config.dataDir)
    this.schedules = new ScheduleService({ dataDir: this.config.dataDir, campaigns: this.campaignsStore, sessions: this.sessions, notifications: this.notifications, audit: this.audit })
    this.promotion = new PromotionService({
      config: this.config,
      hosts: this.hosts,
      sessions: this.sessions,
      mcp: this.mcp,
      browser: this.browser,
      computerUse: this.computerUse,
      workspaces: this.workspaces,
      campaignsStore: this.campaignsStore,
      channels: this.channels,
      drafts: this.drafts,
      approvals: this.approvals,
      audit: this.audit,
      metrics: this.metrics,
      schedules: this.schedules,
    })
    this.connectors = new ConnectorService()
    this.landing = new LandingService({ campaigns: this.campaignsStore, sessions: this.sessions, mcp: this.mcp, connectors: this.connectors })
    this.stt = new SttService(this.config)
    this.doctor = new DoctorService({ config: this.config, hosts: this.hosts, mcp: this.mcp, browser: this.browser, computerUse: this.computerUse, workspaces: this.workspaces, schedules: this.schedules, stt: this.stt })
    this.modelFallbacks = new ModelFallbackService({
      hosts: this.hosts,
      sessions: this.sessions,
      campaigns: this.campaignsStore,
      configuredChain: parseModelFallbackChain(this.config.modelFallbacks?.join(",")),
    })
    this.sessions.setPromptObserver((sessionID, text) => this.modelFallbacks.notePrompt(sessionID, text))
    this.events.on((appEvent) => {
      const event = appEvent.event as { type?: string; data?: { sessionID?: string; error?: unknown } } | null
      const sessionID = event?.data?.sessionID
      if (!sessionID) return
      if (event?.type === "session.execution.started") this.campaignsStore.applyExecutionOutcome(sessionID, "started")
      else if (event?.type === "session.execution.succeeded") {
        this.campaignsStore.applyExecutionOutcome(sessionID, "succeeded")
        void this.promotion.onTurnSucceeded(sessionID).catch((err) => containerLog.warn("el finisher de la campaña falló; la campaña queda en espera revisable", errorMessage(err)))
      }
      else if (event?.type === "session.execution.interrupted") this.campaignsStore.applyExecutionOutcome(sessionID, "interrupted")
      else if (event?.type === "session.execution.failed") this.campaignsStore.applyExecutionOutcome(sessionID, "failed")
    })
    this.events.on(async (appEvent) => {
      const event = appEvent.event as { type?: string; data?: { sessionID?: string; error?: unknown } } | null
      const sessionID = event?.data?.sessionID
      if (!sessionID) return
      if (event?.type === "session.execution.succeeded") this.modelFallbacks.resetEpisode(sessionID)
      else if (event?.type === "session.execution.failed") {
        const result = await this.modelFallbacks.handleExecutionFailed(sessionID, event.data?.error)
        if (result.switched) containerLog.info(`fallback de modelo: sesión ${sessionID} sigue con ${result.model ? `${result.model.providerID}/${result.model.id}` : "otro modelo"}`)
      }
    })
  }

  async migrateCampaignSessionsToDefaultModel(): Promise<void> {
    const target = this.config.defaultModel ? parseModelRef(this.config.defaultModel) : undefined
    if (!target) return
    for (const campaign of this.campaignsStore.list()) {
      if (!campaign.sessionID) continue
      try {
        const session = (await this.sessions.get(campaign.sessionID)) as { model?: { providerID?: string; id?: string } }
        const current = session.model?.providerID && session.model?.id ? { providerID: session.model.providerID, id: session.model.id } : undefined
        if (current && modelKey(current) === modelKey(target)) continue
        await this.sessions.switchModel(campaign.sessionID, target)
        containerLog.info(`sesión de la campaña ${campaign.id} migrada al modelo principal ${modelKey(target)}${current ? ` (antes ${modelKey(current)})` : ""}`)
      } catch (err) {
        containerLog.debug(`migración de modelo omitida en la campaña ${campaign.id} (sesión aún no disponible)`, errorMessage(err))
      }
    }
  }

  async reconcileCampaignStatuses(): Promise<void> {
    await this.migrateCampaignSessionsToDefaultModel()
    for (const campaign of this.campaignsStore.list()) {
      if (!campaign.sessionID || campaign.status !== "researching") continue
      try {
        const result = await this.sessions.messages(campaign.sessionID, { limit: 30 }) as { busy?: boolean; data?: Array<{ kind?: string; ts?: number }> }
        if (result.busy) continue
        const latest = [...(result.data ?? [])].sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0)).at(-1)
        if (latest?.kind === "error") {
          containerLog.info(`reconciliación al arrancar: la campaña ${campaign.id} terminó en error; la marco failed`)
          this.campaignsStore.applyExecutionOutcome(campaign.sessionID, "failed")
        } else {
          containerLog.info(`reconciliación al arrancar: la campaña ${campaign.id} no está trabajando; la marco en espera`)
          this.campaignsStore.applyExecutionOutcome(campaign.sessionID, "succeeded")
        }
      } catch (err) {
        containerLog.debug(`reconciliación de la campaña ${campaign.id} omitida (sesión aún no disponible)`, errorMessage(err))
      }
    }
  }

  async start(): Promise<void> {
    containerLog.info("arrancando servicios: calendario, eventos y host embebido")
    this.schedules.start()
    await this.events.start()
    containerLog.info("calendario y fan-out de eventos activos; calentando el host en segundo plano")
    void this.hosts.ensure()
      .then(async () => {
        containerLog.info("host embebido listo")
        await this.reconcileCampaignStatuses()
      })
      .catch((err) => containerLog.error("el host embebido no pudo iniciar (se reintentará al primer uso)", errorMessage(err)))
  }

  async stop(): Promise<void> {
    containerLog.info("parando servicios: calendario, eventos y host")
    this.schedules.stop()
    await this.events.stop()
    await this.hosts.close()
    containerLog.info("servicios parados")
  }
}

export function createContainer(overrides: Partial<BackendConfig> = {}): AppContainer {
  return new AppContainer(overrides)
}
