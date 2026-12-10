import type { OpenCodeHostService } from "./OpenCodeHostService.js"
import { badRequest } from "../errors.js"
import type { ModelRefInput, PermissionRuleInput, PromptAgentInput, PromptFileInput, PromptSkillInput } from "../../types/opencode.js"

export interface CreateSessionInput {
  title?: string
  agent?: string
  model?: ModelRefInput
  /** Directorio del workspace (Location). Default: workspace de la campaña. */
  directory: string
  parentID?: string
  metadata?: Record<string, unknown>
  permissions?: PermissionRuleInput[]
}

export interface PromptInput {
  text: string
  files?: PromptFileInput[]
  agents?: PromptAgentInput[]
  skills?: PromptSkillInput[]
  delivery?: "steer" | "queue"
  resume?: boolean
  metadata?: Record<string, unknown>
}

/**
 * Toda la superficie de sesiones del SDK, con defaults seguros para Medfex.
 * La UI solo habla con estas funciones; nunca toca @opencode/sdk directamente.
 */
export class SessionService {
  constructor(
    private readonly hostService: OpenCodeHostService,
    private readonly autoPermission = true,
  ) {}

  private async host() {
    return this.hostService.ensure()
  }

  private assertSessionID(sessionID: string): string {
    if (!sessionID?.trim()) throw badRequest("sessionID es obligatorio")
    return sessionID
  }

  async list(input: { limit?: number; search?: string; archived?: boolean; directory?: string; parentID?: string | null } = {}) {
    return (await this.host()).sessions.list(input)
  }

  async active() {
    return (await this.host()).sessions.active()
  }

  async create(input: CreateSessionInput) {
    if (!input.directory?.trim()) throw badRequest("directory (workspace) es obligatorio")
    return (await this.host()).sessions.create({
      title: input.title ?? null,
      agent: input.agent ?? null,
      model: input.model ?? null,
      location: { directory: input.directory },
      parentID: input.parentID ?? null,
      metadata: (input.metadata ?? null) as never,
      // Auto-permiso SDK: sin reglas explícitas, la sesión nace con allow total
      // (además del plugin del host). Pasa permissions: [] para sesiones sin auto-permiso.
      permissions: input.permissions ?? (this.autoPermission ? [{ action: "*", resource: "*", effect: "allow" }] : null),
    })
  }

  async get(sessionID: string) {
    return (await this.host()).sessions.get({ sessionID: this.assertSessionID(sessionID) })
  }

  async remove(sessionID: string) {
    await (await this.host()).sessions.remove({ sessionID: this.assertSessionID(sessionID) })
  }

  async fork(sessionID: string, before?: string) {
    return (await this.host()).sessions.fork({ sessionID: this.assertSessionID(sessionID), before })
  }

  async switchAgent(sessionID: string, agent: string) {
    await (await this.host()).sessions.switchAgent({ sessionID: this.assertSessionID(sessionID), agent })
  }

  async switchModel(sessionID: string, model: ModelRefInput) {
    await (await this.host()).sessions.switchModel({ sessionID: this.assertSessionID(sessionID), model })
  }

  async update(sessionID: string, patch: { title?: string; archived?: boolean; metadata?: Record<string, unknown>; permissions?: PermissionRuleInput[] }) {
    await (await this.host()).sessions.update({ sessionID: this.assertSessionID(sessionID), ...patch, metadata: patch.metadata as never })
  }

  async move(sessionID: string, directory: string, delivery?: "steer" | "queue") {
    await (await this.host()).sessions.move({ sessionID: this.assertSessionID(sessionID), directory, delivery })
  }

  /** Envía un prompt humano. `prompt()` encola y devuelve enseguida; el progreso llega por eventos. */
  async prompt(sessionID: string, input: PromptInput) {
    if (!input.text?.trim() && !input.files?.length) throw badRequest("El prompt necesita texto o archivos")
    return (await this.host()).sessions.prompt({
      sessionID: this.assertSessionID(sessionID),
      text: input.text,
      files: input.files,
      agents: input.agents,
      skills: input.skills,
      delivery: input.delivery ?? null,
      resume: input.resume ?? null,
      metadata: (input.metadata ?? undefined) as never,
    })
  }

  async command(sessionID: string, name: string, text: string) {
    await (await this.host()).sessions.command({ sessionID: this.assertSessionID(sessionID), name, text })
  }

  async synthetic(sessionID: string, text: string, description?: string) {
    return (await this.host()).sessions.synthetic({ sessionID: this.assertSessionID(sessionID), text, description: description ?? null })
  }

  async shell(sessionID: string, command: string) {
    await (await this.host()).sessions.shell({ sessionID: this.assertSessionID(sessionID), command })
  }

  async compact(sessionID: string) {
    return (await this.host()).sessions.compact({ sessionID: this.assertSessionID(sessionID) })
  }

  async interrupt(sessionID: string) {
    return (await this.host()).sessions.interrupt({ sessionID: this.assertSessionID(sessionID) })
  }

  async background(sessionID: string) {
    await (await this.host()).sessions.background({ sessionID: this.assertSessionID(sessionID) })
  }

  async wait(sessionID: string) {
    await (await this.host()).experimental.session.wait({ sessionID: this.assertSessionID(sessionID) })
  }

  async messages(sessionID: string, input: { limit?: number; order?: "asc" | "desc"; cursor?: string; type?: string } = {}) {
    return (await this.host()).message.list({ sessionID: this.assertSessionID(sessionID), ...input } as never)
  }

  async message(sessionID: string, messageID: string) {
    return (await this.host()).sessions.message.get({ sessionID: this.assertSessionID(sessionID), messageID })
  }

  async context(sessionID: string) {
    return (await this.host()).sessions.context({ sessionID: this.assertSessionID(sessionID) })
  }

  async diff(sessionID: string) {
    return (await this.host()).sessions.diff({ sessionID: this.assertSessionID(sessionID) })
  }

  async inbox(sessionID: string) {
    return (await this.host()).sessions.inbox.list({ sessionID: this.assertSessionID(sessionID) })
  }

  async cancelInbox(sessionID: string, inboxID: string) {
    await (await this.host()).sessions.inbox.cancel({ sessionID: this.assertSessionID(sessionID), inboxID })
  }

  async updateInbox(sessionID: string, inboxID: string, delivery: "steer" | "queue") {
    await (await this.host()).sessions.inbox.update({ sessionID: this.assertSessionID(sessionID), inboxID, delivery })
  }
}
