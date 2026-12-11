export interface BackendSession {
  id: string
  title?: string
  agent?: string
  projectID?: string
  parentID?: string
  time?: { created?: number; updated?: number; archived?: number }
  location?: { directory?: string }
  [key: string]: unknown
}

export interface PermissionRequestDTO {
  id: string
  sessionID: string
  action: string
  resources: string[]
  message?: string
  [key: string]: unknown
}

export interface AgentDTO { id: string; name?: string; description?: string; mode?: string; hidden?: boolean; [k: string]: unknown }
export interface SkillDTO { id: string; name?: string; description?: string; [k: string]: unknown }
export interface McpServerDTO {
  name: string
  status: string | { type: string; [k: string]: unknown }
  [k: string]: unknown
}

export interface AppEventEnvelope {
  type: string
  receivedAt: number
  event: { type: string; data?: Record<string, unknown> & { sessionID?: string }; [k: string]: unknown } | null
}

export interface VisibleChatImage { url: string; name?: string }

export interface VisibleChatMessage {
  id: string
  role: "user" | "assistant"
  kind: "message" | "error"
  text: string
  ts: number
  images: VisibleChatImage[]
  errorCode?: string
  errorMessage?: string
}

export type ActivityPhase = "thinking" | "writing" | "tool" | "compacting" | "retrying" | "working" | "model"

export interface BackendHealth { ok: boolean; service?: string; version?: string }

export interface BackendStatus { running: boolean; ready?: boolean; transport?: string }
