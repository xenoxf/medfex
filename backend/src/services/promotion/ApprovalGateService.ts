import type { PermissionDecision } from "../../types/opencode.js"
import type { PermissionClass } from "../../types/promotion.js"
import type { PermissionService } from "../opencode/PermissionService.js"
import type { AuditService } from "./AuditService.js"

/**
 * Approval gate de Medfex — la regla de oro de la app:
 *
 *   El agente INVESTIGA y REDACTA solo. Publicar (post, submit, launch…)
 *   exige aprobación humana explícita por borrador, vía permission.reply
 *   con decision "once". Un "always" sobre una acción de publicación se
 *   degrada a "once" automáticamente y queda en auditoría.
 *
 * Aunque el modelo pidiera permiso, este servicio clasifica la acción para
 * que la UI pueda mostrar el riesgo correcto ("vas a publicar en X").
 */
const PUBLISH_HINTS = ["producthunt", "product-hunt", "submit", "publish", "post", "launch", "show hn", "reddit", "indiehackers"]
const BROWSER_HINTS = ["playwright", "browser", "chrome"]
const COMPUTER_USE_HINTS = ["computer", "open-computer-use", "ocu", "desktop"]

export class ApprovalGateService {
  constructor(
    private readonly permissions: PermissionService,
    private readonly audit: AuditService,
    private readonly requireApproval: boolean,
  ) {}

  classify(action: string, resources: string[] = []): PermissionClass {
    const haystack = `${action} ${resources.join(" ")}`.toLowerCase()
    if (COMPUTER_USE_HINTS.some((h) => haystack.includes(h))) return "computer_use"
    if (PUBLISH_HINTS.some((h) => haystack.includes(h)) && (haystack.includes("click") || haystack.includes("submit") || haystack.includes("post") || haystack.includes("publish") || haystack.includes("launch"))) return "publish"
    if (BROWSER_HINTS.some((h) => haystack.includes(h))) return "browser"
    if (action === "shell" || action === "edit") return "external_write"
    return "safe"
  }

  isPublish(action: string, resources: string[] = []): boolean {
    return this.classify(action, resources) === "publish"
  }

  /**
   * Única vía para responder permisos de la UI. Aplica la degradación
   * always->once en publicaciones y audita toda decisión.
   */
  async decide(input: { campaignID?: string; sessionID: string; requestID: string; decision: PermissionDecision; message?: string; action?: string; resources?: string[] }): Promise<{ effectiveDecision: PermissionDecision; downgraded: boolean }> {
    let effective = input.decision
    let downgraded = false
    const cls = input.action ? this.classify(input.action, input.resources ?? []) : "safe"
    if (this.requireApproval && cls === "publish" && input.decision === "always") {
      effective = "once"
      downgraded = true
    }
    await this.permissions.reply(input.sessionID, input.requestID, effective, input.message)
    this.audit.record({ campaignID: input.campaignID, sessionID: input.sessionID, action: "permission.reply", detail: { requestID: input.requestID, requested: input.decision, effective, downgraded, class: cls } })
    return { effectiveDecision: effective, downgraded }
  }

  /** Legalidad para publicar un borrador: debe existir y estar aprobado por la persona. */
  assertDraftPublishable(draft: { status: string }): void {
    if (draft.status !== "approved") {
      throw new Error(`El borrador está en estado "${draft.status}"; necesita aprobación humana antes de publicar`)
    }
  }
}
