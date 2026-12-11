import type { OpenCode } from "@opencode/sdk"
import type { OpenCodeEvent } from "@opencode/sdk"

export type OpenCodeHost = Awaited<ReturnType<typeof OpenCode.create>>

export type { OpenCodeEvent }

export interface AppEvent {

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

export type JsonValueInput = string | number | boolean | null | JsonValueInput[] | { [key: string]: JsonValueInput }

export interface PermissionCreateInput {
  sessionID: string
  id?: string
  action: string
  resources: string[]
  save?: string[]
  metadata?: { [key: string]: JsonValueInput }
  agent?: string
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
