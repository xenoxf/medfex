import { ConfigService } from "./services/config/ConfigService.js"
import { OpenCodeHostService } from "./services/opencode/OpenCodeHostService.js"
import { SessionService } from "./services/opencode/SessionService.js"
import { EventService } from "./services/opencode/EventService.js"
import { PermissionService } from "./services/opencode/PermissionService.js"
import { AgentService, CommandService, ModelService, OpenCodeConfigService, ProjectService, ProviderService, SkillService } from "./services/opencode/CatalogServices.js"
import { McpService } from "./services/opencode/McpService.js"
import { FileService } from "./services/opencode/FileService.js"
import { FormService, GenerateService, ReferenceService, WebSearchService, WorktreeService } from "./services/opencode/ExtraServices.js"
import type { BackendConfig } from "./types/config.js"

/**
 * Contenedor de servicios (DI manual, sin framework).
 * Añade aquí cada servicio nuevo: se instancia una vez y se expone a las rutas.
 */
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

  constructor(configOverrides: Partial<BackendConfig> = {}) {
    this.configService = new ConfigService(configOverrides)
    this.config = this.configService.config
    this.hosts = new OpenCodeHostService(this.config)
    this.events = new EventService(this.hosts)
    this.sessions = new SessionService(this.hosts)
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
  }

  /** Calienta el host embebido y arranca el fan-out de eventos, sin bloquear al servidor HTTP. */
  async start(): Promise<void> {
    await this.events.start()
    void this.hosts.ensure().catch((err) => console.error("[host] no pudo iniciar:", err instanceof Error ? err.message : err))
  }

  async stop(): Promise<void> {
    await this.events.stop()
    await this.hosts.close()
  }
}

export function createContainer(overrides: Partial<BackendConfig> = {}): AppContainer {
  return new AppContainer(overrides)
}
