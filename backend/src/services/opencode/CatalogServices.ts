import type { OpenCodeHostService } from "./OpenCodeHostService.js"
import { badRequest } from "../errors.js"

export class AgentService {
  constructor(private readonly hosts: OpenCodeHostService) {}
  async list(directory?: string) {
    return (await this.hosts.ensure()).agent.list(directory ? { location: { directory } } : undefined)
  }
  async get(agentID: string, directory?: string) {
    if (!agentID.trim()) throw badRequest("agentID es obligatorio")
    return (await this.hosts.ensure()).agent.get({ id: agentID, ...(directory ? { location: { directory } } : {}) } as never)
  }
}

export class SkillService {
  constructor(private readonly hosts: OpenCodeHostService) {}
  async list(directory?: string) {
    return (await this.hosts.ensure()).skill.list(directory ? { location: { directory } } : undefined)
  }

  async file(id: string, path: string, directory?: string) {
    return (await this.hosts.ensure()).experimental.skill.file({ id, path, ...(directory ? { location: { directory } } : {}) } as never)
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
    if (!directory && !types?.length) return host.model.list()
    return host.model.list({ ...(directory ? { location: { directory } } : {}), types } as never)
  }
  async default(directory?: string) {
    return (await this.hosts.ensure()).model.default(directory ? { location: { directory } } : undefined)
  }
}

export class ProviderService {
  constructor(private readonly hosts: OpenCodeHostService) {}
  async list(directory?: string) {
    return (await this.hosts.ensure()).provider.list(directory ? { location: { directory } } : undefined)
  }
  async get(providerID: string, directory?: string) {
    if (!providerID.trim()) throw badRequest("providerID es obligatorio")
    return (await this.hosts.ensure()).provider.get({ providerID, ...(directory ? { location: { directory } } : {}) } as never)
  }
}

export class ProjectService {
  constructor(private readonly hosts: OpenCodeHostService) {}
  async list(archived = false) {
    return (await this.hosts.ensure()).project.list({ archived })
  }
  async update(projectID: string, patch: Record<string, unknown>) {
    return (await this.hosts.ensure()).project.update({ projectID, ...patch } as never)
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

  async update(patch: Record<string, unknown>) {
    return (await this.hosts.ensure()).experimental.config.update(patch as never)
  }
}
