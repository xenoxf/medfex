/**
 * Tipos del host OpenCode embebido (@opencode/sdk v2.5).
 * Re-exportamos solo lo que consumen nuestros servicios; el resto se pasa tal cual (JSON).
 */
import type { OpenCode } from "@opencode/sdk"
import type { OpenCodeEvent } from "@opencode/sdk"

/** Host creado con `OpenCode.create()` (Interface del SDK: cliente completo + sessions/events + close). */
export type OpenCodeHost = Awaited<ReturnType<typeof OpenCode.create>>

/** Evento nativo V2: { id, created, type, location?, data } — ver @opencode/client generated types. */
export type { OpenCodeEvent }

/** Envelope que el backend emite a la UI/SSE: evento nativo + marca de recepción. */
export interface AppEvent {
  /** type nativo, ej: "session.text.delta" | "session.tool.called" | "permission.asked" */
  type: string
  receivedAt: number
  event: OpenCodeEvent
}

export type PermissionDecision = "once" | "always" | "reject"

export interface PermissionRuleInput {
  action: string
  resource: string
  effect: "allow" | "deny" | "ask"
}

export interface ModelRefInput {
  id: string
  providerID: string
  variant?: string
}

export interface PromptFileInput {
  uri: string
  name?: string
  description?: string
  source?: { type: "inline" } | { type: "uri"; uri: string }
}

export interface PromptSkillInput { id: string }
export interface PromptAgentInput { name: string }
