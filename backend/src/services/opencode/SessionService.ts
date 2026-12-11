import type { OpenCodeHostService } from "./OpenCodeHostService.js"
import { badRequest, requiredString } from "../errors.js"
import { isAllowedModel } from "../config/ConfigService.js"
import type { ModelRefInput, PermissionRuleInput, PromptAgentInput, PromptFileInput, PromptSkillInput } from "../../types/opencode.js"
import { createLogger, errorMessage } from "../logger.js"
import { toVisibleChatMessages } from "./ChatMessageVisibility.js"

const sessionLog = createLogger("sessions")

export interface CreateSessionInput {
  title?: string
  agent?: string
  model?: ModelRefInput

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

export class SessionService {
  private promptObserver: ((sessionID: string, text: string) => void) | undefined

  constructor(
    private readonly hostService: OpenCodeHostService,
    private readonly autoPermission = true,
  ) {}

  setPromptObserver(observer: (sessionID: string, text: string) => void): void {
    this.promptObserver = observer
  }

  private async host() {
    return this.hostService.ensure()
  }

  private assertSessionID(sessionID: string): string {
    return requiredString(sessionID, "sessionID")
  }

  async list(input: { limit?: number; search?: string; archived?: boolean; directory?: string; parentID?: string | null } = {}) {
    return (await this.host()).sessions.list(input)
  }

  async active() {
    return (await this.host()).sessions.active()
  }

  async create(input: CreateSessionInput) {
    requiredString(input?.directory, "directory (workspace)")
    sessionLog.info(`creando sesión agente=${input.agent ?? "defecto"} título=${input.title ?? "sin título"} directorio=${input.directory} autoPermiso=${input.permissions ? "explícito" : this.autoPermission}`)
    return (await this.host()).sessions.create({
      title: input.title ?? null,
      agent: input.agent ?? null,
      model: input.model ?? null,
      location: { directory: input.directory },
      parentID: input.parentID ?? null,
      metadata: (input.metadata ?? null) as never,
      permissions: input.permissions ?? (this.autoPermission ? [{ action: "*", resource: "*", effect: "allow" }] : null),
    })
  }

  async get(sessionID: string) {
    return (await this.host()).sessions.get({ sessionID: this.assertSessionID(sessionID) })
  }

  async remove(sessionID: string) {
    sessionLog.info(`eliminando sesión ${sessionID}`)
    await (await this.host()).sessions.remove({ sessionID: this.assertSessionID(sessionID) })
  }

  async fork(sessionID: string, before?: string) {
    sessionLog.info(`rama (fork) de la sesión ${sessionID}${before ? ` antes de ${before}` : ""}`)
    return (await this.host()).sessions.fork({ sessionID: this.assertSessionID(sessionID), before })
  }

  async switchAgent(sessionID: string, agent: string) {
    sessionLog.info(`sesión ${sessionID}: cambiar agente -> ${agent}`)
    await (await this.host()).sessions.switchAgent({ sessionID: this.assertSessionID(sessionID), agent })
  }

  async switchModel(sessionID: string, model: ModelRefInput) {
    requiredString(model?.providerID, "model.providerID")
    requiredString(model?.id, "model.id")
    if (!isAllowedModel(model)) throw badRequest("La app usa siempre Muse Ember 1.1 Free (y SubQ Savant 1.4 Free solo si el principal falla); no se puede cambiar a otro modelo")
    sessionLog.info(`sesión ${sessionID}: cambiar modelo -> ${model.providerID}/${model.id}`)
    await (await this.host()).sessions.switchModel({ sessionID: this.assertSessionID(sessionID), model })
  }

  async update(sessionID: string, patch: { title?: string; archived?: boolean; metadata?: Record<string, unknown>; permissions?: PermissionRuleInput[] }) {
    sessionLog.debug(`sesión ${sessionID}: actualizar ${JSON.stringify(Object.keys(patch))}`)
    await (await this.host()).sessions.update({ sessionID: this.assertSessionID(sessionID), ...patch, metadata: patch.metadata as never })
  }

  async move(sessionID: string, directory: string, delivery?: "steer" | "queue") {
    requiredString(directory, "directory")
    sessionLog.info(`sesión ${sessionID}: mover a ${directory} entrega=${delivery ?? "defecto"}`)
    await (await this.host()).sessions.move({ sessionID: this.assertSessionID(sessionID), directory, delivery })
  }

  async prompt(sessionID: string, input: PromptInput) {
    if (input?.text !== undefined && typeof input.text !== "string") throw badRequest("text debe ser un string")
    if (!input?.text?.trim() && !input?.files?.length) throw badRequest("El prompt necesita texto o archivos")
    sessionLog.info(`prompt a la sesión ${sessionID}: texto=${input.text?.length ?? 0} chars archivos=${input.files?.length ?? 0} skills=${input.skills?.map((s) => s.id).join(",") || "ninguna"} entrega=${input.delivery ?? "defecto"}`)
    try {
      this.promptObserver?.(this.assertSessionID(sessionID), input.text ?? "")
    } catch (err) {
      sessionLog.debug("el observador de prompts falló; el prompt sigue su curso", errorMessage(err))
    }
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
    requiredString(name, "name")
    if (typeof text !== "string") throw badRequest("text es obligatorio")
    sessionLog.info(`comando /${name} en la sesión ${sessionID}: ${text.length} chars`)
    await (await this.host()).sessions.command({ sessionID: this.assertSessionID(sessionID), name, text })
  }

  async synthetic(sessionID: string, text: string, description?: string) {
    sessionLog.debug(`mensaje sintético en la sesión ${sessionID}: ${description ?? text.slice(0, 60)}`)
    return (await this.host()).sessions.synthetic({ sessionID: this.assertSessionID(sessionID), text, description: description ?? null })
  }

  async shell(sessionID: string, command: string) {
    requiredString(command, "command")
    sessionLog.warn(`shell en la sesión ${sessionID}: ${command}`)
    await (await this.host()).sessions.shell({ sessionID: this.assertSessionID(sessionID), command })
  }

  async compact(sessionID: string) {
    sessionLog.info(`compactando el contexto de la sesión ${sessionID}`)
    return (await this.host()).sessions.compact({ sessionID: this.assertSessionID(sessionID) })
  }

  async interrupt(sessionID: string) {
    sessionLog.info(`interrumpiendo la ejecución de la sesión ${sessionID}`)
    return (await this.host()).sessions.interrupt({ sessionID: this.assertSessionID(sessionID) })
  }

  async background(sessionID: string) {
    sessionLog.info(`pasando la sesión ${sessionID} a segundo plano`)
    await (await this.host()).sessions.background({ sessionID: this.assertSessionID(sessionID) })
  }

  async wait(sessionID: string) {
    sessionLog.debug(`esperando a que la sesión ${sessionID} termine su turno`)
    await (await this.host()).experimental.session.wait({ sessionID: this.assertSessionID(sessionID) })
  }

  async messages(sessionID: string, input: { limit?: number; order?: "asc" | "desc"; cursor?: string; type?: string } = {}) {
    const raw = await (await this.host()).message.list({ sessionID: this.assertSessionID(sessionID), ...input } as never) as { data?: unknown; cursor?: unknown }
    if (input.type) return raw
    const visible = toVisibleChatMessages(raw)
    sessionLog.debug(`mensajes visibles en sesión ${sessionID}: ${visible.data.length} (ocupado=${visible.busy})`)
    return { data: visible.data, cursor: raw.cursor ?? null, busy: visible.busy, activityPhase: visible.activityPhase ?? null, activityTool: visible.activityTool ?? null }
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
