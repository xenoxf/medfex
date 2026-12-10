import type { OpenCodeHostService } from "./OpenCodeHostService.js"
import { badRequest } from "../errors.js"
import type { ModelRefInput } from "../../types/opencode.js"

/** Worktrees (aislar el trabajo del agente por campaña/rama). Requiere projectID de una sesión. */
export class WorktreeService {
  constructor(private readonly hosts: OpenCodeHostService) {}
  private req(projectID: string) {
    if (!projectID.trim()) throw badRequest("projectID es obligatorio")
    return projectID
  }
  async list(projectID: string) {
    return (await this.hosts.ensure()).worktree.list({ projectID: this.req(projectID) })
  }
  async create(projectID: string, input: { name?: string; branch?: string; from?: string; directory?: string } = {}) {
    return (await this.hosts.ensure()).worktree.create({ projectID: this.req(projectID), ...input })
  }
  async remove(projectID: string, directory: string, force = false) {
    await (await this.hosts.ensure()).worktree.remove({ projectID: this.req(projectID), directory, force })
  }
  async refresh(projectID: string) {
    await (await this.hosts.ensure()).worktree.refresh({ projectID: this.req(projectID) })
  }
}

/** Búsqueda web de OpenCode (providers configurados por el usuario). */
export class WebSearchService {
  constructor(private readonly hosts: OpenCodeHostService) {}
  async providers(directory?: string) {
    return (await this.hosts.ensure()).websearch.providers(directory ? { location: { directory } } : undefined)
  }
  async query(query: string, directory?: string, providerID?: string) {
    if (!query.trim()) throw badRequest("query es obligatoria")
    return (await this.hosts.ensure()).websearch.query({ query, providerID, ...(directory ? { location: { directory } } : {}) })
  }
}

/**
 * Formularios (elicitación): el agente/MCP puede pedir datos al usuario con un
 * formulario tipado en vez de texto libre. La UI responde con `reply()`.
 */
export class FormService {
  constructor(private readonly hosts: OpenCodeHostService) {}

  async listGlobal(directory?: string) {
    return (await this.hosts.ensure()).form.list(directory ? { location: { directory } } : undefined)
  }
  async list(sessionID: string) {
    return (await this.hosts.ensure()).sessions.form.list({ sessionID })
  }
  async create(sessionID: string, input: { title: string; fields: unknown[]; metadata?: Record<string, unknown> }) {
    return (await this.hosts.ensure()).sessions.form.create({ sessionID, ...input } as never)
  }
  async get(sessionID: string, formID: string) {
    return (await this.hosts.ensure()).sessions.form.get({ sessionID, formID } as never)
  }
  async reply(sessionID: string, formID: string, answer: Record<string, string | number | boolean | string[]>) {
    await (await this.hosts.ensure()).sessions.form.reply({ sessionID, formID, answer })
  }
  async cancel(sessionID: string, formID: string) {
    await (await this.hosts.ensure()).sessions.form.cancel({ sessionID, formID } as never)
  }
}

/** Generación experimental: texto (decisiones/borradores), imágenes y video (assets de la promo). */
export class GenerateService {
  constructor(private readonly hosts: OpenCodeHostService) {}
  async text(prompt: string, model?: ModelRefInput) {
    if (!prompt.trim()) throw badRequest("prompt es obligatorio")
    return (await this.hosts.ensure()).experimental.generate.text({ prompt, model: model ?? null })
  }
  async image(prompt: string, model?: ModelRefInput) {
    return (await this.hosts.ensure()).experimental.generate.image({ prompt, model: model ?? null } as never)
  }
  async videoCreate(prompt: string, model?: ModelRefInput) {
    return (await this.hosts.ensure()).experimental.generate.video.create({ prompt, model: model ?? null } as never)
  }
  async videoGet(id: string) {
    return (await this.hosts.ensure()).experimental.generate.video.get({ id } as never)
  }
  async decisions(input: unknown) {
    return (await this.hosts.ensure()).experimental.generate.decisions(input as never)
  }
}

/** Referencias de contexto declaradas en config (directorios/repos de apoyo). */
export class ReferenceService {
  constructor(private readonly hosts: OpenCodeHostService) {}
  async list(directory?: string) {
    return (await this.hosts.ensure()).reference.list(directory ? { location: { directory } } : undefined)
  }
}
