import type { OpenCodeHostService } from "./OpenCodeHostService.js"
import { badRequest, requiredString } from "../errors.js"
import type { PermissionCreateInput, PermissionDecision } from "../../types/opencode.js"
import { createLogger } from "../logger.js"

const permissionLog = createLogger("permissions")

export class PermissionService {
  constructor(private readonly hostService: OpenCodeHostService) {}

  private assert(sessionID: string, requestID?: string) {
    requiredString(sessionID, "sessionID")
    if (requestID !== undefined) requiredString(requestID, "requestID")
  }

  async list(sessionID: string) {
    this.assert(sessionID)
    return (await this.hostService.ensure()).permission.list({ sessionID })
  }

  async get(sessionID: string, requestID: string) {
    this.assert(sessionID, requestID)
    return (await this.hostService.ensure()).permission.get({ sessionID, requestID })
  }

  async reply(sessionID: string, requestID: string, decision: PermissionDecision, message?: string) {
    this.assert(sessionID, requestID)
    if (!["once", "always", "reject"].includes(decision)) throw badRequest(`decision inválida: ${decision}`)
    permissionLog.info(`respuesta a permiso ${requestID} en sesión ${sessionID}: ${decision}`)
    await (await this.hostService.ensure()).permission.reply({ sessionID, requestID, decision, message })
  }

  async create(input: PermissionCreateInput) {
    requiredString(input?.sessionID, "sessionID")
    requiredString(input?.action, "action")
    if (!Array.isArray(input?.resources) || input.resources.length === 0 || input.resources.some((r) => typeof r !== "string" || !r.trim())) {
      throw badRequest("resources debe ser una lista no vacía de strings")
    }
    permissionLog.info(`creando petición de permiso ${input.action} sobre ${input.resources.join(", ")} sesión=${input.sessionID}`)
    return (await this.hostService.ensure()).permission.create(input)
  }

  async savedList() {
    return (await this.hostService.ensure()).permission.saved.list()
  }

  async savedUpdate(input: { id: string; action?: string; resource?: string }) {
    if (!input.id?.trim()) throw badRequest("id es obligatorio")
    permissionLog.info(`actualizando regla guardada ${input.id}: ${input.action ?? ""} ${input.resource ?? ""}`.trim())
    return (await this.hostService.ensure()).permission.saved.update(input as never)
  }

  async savedRemove(id: string) {
    if (!id?.trim()) throw badRequest("id es obligatorio")
    permissionLog.info(`eliminando regla guardada ${id}`)
    await (await this.hostService.ensure()).permission.saved.remove({ id } as never)
  }
}
