import type { OpenCodeHostService } from "./OpenCodeHostService.js"
import { badRequest, requiredString } from "../errors.js"
import { createLogger } from "../logger.js"

const catalogLog = createLogger("catalog")

export interface OpenCodeConfigUpdateInput {
  shell?: string | null
  agents?: { title?: { model?: string | null } }
  experimental?: { mcp_apps?: boolean | null }
}

export class AgentService {
  constructor(private readonly hosts: OpenCodeHostService) {}
  async list(directory?: string) {
    return (await this.hosts.ensure()).agent.list(directory ? { location: { directory } } : undefined)
  }
  async get(agentID: string, directory?: string) {
    if (!agentID.trim()) throw badRequest("agentID es obligatorio")
    return (await this.hosts.ensure()).agent.get({ agentID, ...(directory ? { location: { directory } } : {}) })
  }
}

export class SkillService {
  constructor(private readonly hosts: OpenCodeHostService) {}
  async list(directory?: string) {
    return (await this.hosts.ensure()).skill.list(directory ? { location: { directory } } : undefined)
  }

  async file(id: string, path: string, directory?: string) {
    return (await this.hosts.ensure()).experimental.skill.file({ skillID: id, path, ...(directory ? { location: { directory } } : {}) })
  }
}

export class CommandService {
  constructor(private readonly hosts: OpenCodeHostService) {}
  async list(directory?: string) {
    return (await this.hosts.ensure()).command.list(directory ? { location: { directory } } : undefined)
  }
}

export class ModelService {
  constructor(private readonly hosts: OpenCodeHostService) {}
  async list(directory?: string, types?: string[]) {
    const host = await this.hosts.ensure()
    const call = () => (!directory && !types?.length ? host.model.list() : host.model.list({ ...(directory ? { location: { directory } } : {}), types }))
    const first = await call()
    if (Array.isArray(first?.data) && first.data.length === 0) {
      catalogLog.warn("el catálogo de modelos llegó vacío al arrancar; reintento tras una breve espera")
      await new Promise((resolve) => setTimeout(resolve, 1_200))
      const second = await call()
      if (Array.isArray(second?.data) && second.data.length > 0) return second
      return first
    }
    return first
  }
  async default(directory?: string) {
    return (await this.hosts.ensure()).model.default(directory ? { location: { directory } } : undefined)
  }
}

function redactProviderSecrets(raw: unknown): unknown {
  const record = (raw ?? {}) as Record<string, any>
  const redactOne = (provider: any) => {
    if (!provider || typeof provider !== "object" || !provider.settings || typeof provider.settings !== "object") return provider
    const settings = { ...provider.settings }
    if ("apiKey" in settings) settings.apiKey = "[redacted]"
    if ("api_key" in settings) settings.api_key = "[redacted]"
    return { ...provider, settings }
  }
  if (Array.isArray(record.data)) return { ...record, data: record.data.map(redactOne) }
  if (record.data && typeof record.data === "object") return { ...record, data: redactOne(record.data) }
  return raw
}

export class ProviderService {
  constructor(private readonly hosts: OpenCodeHostService) {}
  async list(directory?: string) {
    const raw = await (await this.hosts.ensure()).provider.list(directory ? { location: { directory } } : undefined)
    return redactProviderSecrets(raw) as never
  }
  async get(providerID: string, directory?: string) {
    if (!providerID.trim()) throw badRequest("providerID es obligatorio")
    const raw = await (await this.hosts.ensure()).provider.get({ providerID, ...(directory ? { location: { directory } } : {}) } as never)
    return redactProviderSecrets(raw) as never
  }
}

export class ProjectService {
  constructor(private readonly hosts: OpenCodeHostService) {}
  async list(archived = false) {
    return (await this.hosts.ensure()).project.list({ archived })
  }
  async update(projectID: string, patch: Record<string, unknown>) {
    return (await this.hosts.ensure()).project.update({ ...patch, projectID: requiredString(projectID, "projectID") } as never)
  }
}

export class OpenCodeConfigService {
  constructor(private readonly hosts: OpenCodeHostService) {}
  async get(directory?: string) {
    return (await this.hosts.ensure()).config.get(directory ? { location: { directory } } : undefined)
  }
  async shells() {
    return (await this.hosts.ensure()).config.shells()
  }

  async update(patch: OpenCodeConfigUpdateInput) {
    return (await this.hosts.ensure()).experimental.config.update(patch)
  }
}
