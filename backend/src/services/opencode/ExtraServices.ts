import type { OpenCodeHostService } from "./OpenCodeHostService.js"
import { badRequest, requiredString } from "../errors.js"
import type { ModelRefInput } from "../../types/opencode.js"

export class WorktreeService {
  constructor(private readonly hosts: OpenCodeHostService) {}
  private req(projectID: string) {
    return requiredString(projectID, "projectID")
  }
  async list(projectID: string) {
    return (await this.hosts.ensure()).worktree.list({ projectID: this.req(projectID) })
  }
  async create(projectID: string, input: { name?: string; branch?: string; from?: string; directory?: string } = {}) {
    return (await this.hosts.ensure()).worktree.create({ ...input, projectID: this.req(projectID) })
  }
  async remove(projectID: string, directory: string, force = false) {
    await (await this.hosts.ensure()).worktree.remove({ projectID: this.req(projectID), directory, force })
  }
  async refresh(projectID: string) {
    await (await this.hosts.ensure()).worktree.refresh({ projectID: this.req(projectID) })
  }
}

export class WebSearchService {
  constructor(private readonly hosts: OpenCodeHostService) {}
  async providers(directory?: string) {
    return (await this.hosts.ensure()).websearch.providers(directory ? { location: { directory } } : undefined)
  }
  async query(query: string, directory?: string, providerID?: string) {
    requiredString(query, "query")
    return (await this.hosts.ensure()).websearch.query({ query, providerID, ...(directory ? { location: { directory } } : {}) })
  }
}

export class FormService {
  constructor(private readonly hosts: OpenCodeHostService) {}
  private req(sessionID: string) {
    return requiredString(sessionID, "sessionID")
  }

  async listGlobal(directory?: string) {
    return (await this.hosts.ensure()).form.list(directory ? { location: { directory } } : undefined)
  }
  async list(sessionID: string) {
    return (await this.hosts.ensure()).sessions.form.list({ sessionID })
  }
  async create(sessionID: string, input: { title: string; fields: unknown[]; metadata?: Record<string, unknown> }) {
    return (await this.hosts.ensure()).sessions.form.create({ ...input, sessionID: this.req(sessionID) } as never)
  }
  async get(sessionID: string, formID: string) {
    return (await this.hosts.ensure()).sessions.form.get({ formID, sessionID: this.req(sessionID) })
  }
  async reply(sessionID: string, formID: string, answer: Record<string, string | number | boolean | string[]>) {
    await (await this.hosts.ensure()).sessions.form.reply({ sessionID, formID, answer })
  }
  async cancel(sessionID: string, formID: string) {
    await (await this.hosts.ensure()).sessions.form.cancel({ formID, sessionID: this.req(sessionID) })
  }
}

export class GenerateService {
  constructor(private readonly hosts: OpenCodeHostService) {}
  async text(prompt: string, model?: ModelRefInput) {
    requiredString(prompt, "prompt")
    return (await this.hosts.ensure()).experimental.generate.text({ prompt, model: model ?? null })
  }
  async image(prompt: string, model?: ModelRefInput) {
    requiredString(prompt, "prompt")
    if (!model?.id || !model?.providerID) throw badRequest("model es obligatorio para generar imágenes")
    return (await this.hosts.ensure()).experimental.generate.image({ prompt, model })
  }
  async videoCreate(prompt: string, model?: ModelRefInput) {
    requiredString(prompt, "prompt")
    if (!model?.id || !model?.providerID) throw badRequest("model es obligatorio para generar video")
    return (await this.hosts.ensure()).experimental.generate.video.create({ prompt, model })
  }
  async videoGet(id: string) {
    requiredString(id, "id")
    return (await this.hosts.ensure()).experimental.generate.video.get({ id })
  }
  async decisions(input: unknown) {
    const record = input as { model?: { id?: unknown; providerID?: unknown }; input?: unknown; questions?: unknown } | null
    if (!record || typeof record !== "object" || !record.model?.id || !record.model?.providerID || !Array.isArray(record.input) || !Array.isArray(record.questions)) {
      throw badRequest("decisions necesita {model:{id,providerID}, input:[], questions:[]}")
    }
    return (await this.hosts.ensure()).experimental.generate.decisions(input as never)
  }
}

export class ReferenceService {
  constructor(private readonly hosts: OpenCodeHostService) {}
  async list(directory?: string) {
    return (await this.hosts.ensure()).reference.list(directory ? { location: { directory } } : undefined)
  }
}
