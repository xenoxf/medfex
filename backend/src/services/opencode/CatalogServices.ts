import type { OpenCodeHostService } from "./OpenCodeHostService.js"
import { badRequest } from "../errors.js"

/** Agentes disponibles en el Location (build, plan, y los nuestros: promoter, researcher, publisher…). */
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

/** Skills descubiertas (las de .opencode/skills del proyecto + configuradas en opencode.jsonc). */
export class SkillService {
  constructor(private readonly hosts: OpenCodeHostService) {}
  async list(directory?: string) {
    return (await this.hosts.ensure()).skill.list(directory ? { location: { directory } } : undefined)
  }
  /** Lee el SKILL.md (o archivo de soporte) de una skill, vía experimental.skill.file. */
  async file(id: string, path: string, directory?: string) {
    return (await this.hosts.ensure()).experimental.skill.file({ id, path, ...(directory ? { location: { directory } } : {}) } as never)
  }
}

/** Comandos slash disponibles (plantillas de prompt definidas en config / MCP). */
export class CommandService {
  constructor(private readonly hosts: OpenCodeHostService) {}
  async list(directory?: string) {
    return (await this.hosts.ensure()).command.list(directory ? { location: { directory } } : undefined)
  }
}

/** Modelos y modelos por defecto según providers conectados. */
export class ModelService {
  constructor(private readonly hosts: OpenCodeHostService) {}
  async list(directory?: string, types?: string[]) {
    return (await this.hosts.ensure()).model.list({ ...(directory ? { location: { directory } } : {}), types } as never)
  }
  async default(directory?: string) {
    return (await this.hosts.ensure()).model.default(directory ? { location: { directory } } : undefined)
  }
}

/** Providers configurados/conectados. Nunca exponer credenciales: el SDK ya las redacta en list/get. */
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

/** Proyectos conocidos por OpenCode y su config efectiva/shells. */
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
  /** Aplica overrides de config en runtime (experimental). Úsalo con cuidado: persiste en el Location. */
  async update(patch: Record<string, unknown>) {
    return (await this.hosts.ensure()).experimental.config.update(patch as never)
  }
}
