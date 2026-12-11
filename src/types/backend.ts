export interface ModelRefDTO {
  providerID: string
  id: string
}

export interface ModelOptionDTO {
  key: string
  providerID: string
  providerName: string
  id: string
  name: string
  free: boolean
  latest: boolean
  contextLimit?: number
  outputLimit?: number
  inputModalities: string[]
  outputModalities: string[]
  supportsTools?: boolean
  reasoning?: boolean
}

export interface BackendSession {
  id: string
  title?: string
  agent?: string
  model?: ModelRefDTO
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
  kind: "message" | "error" | "activity"
  text: string
  ts: number
  images: VisibleChatImage[]
  errorCode?: string
  errorMessage?: string
  activityKind?: "reasoning" | "tool"
  partOf?: string
  ordinal?: number
  toolId?: string
  toolName?: string
  toolCategory?: string
  toolStatus?: string
  toolInputSummary?: string
  toolInputDetail?: string
  toolOutput?: string
  durationMs?: number
  modelLabel?: string
  turnDurationMs?: number
  endedAt?: number
}

export type ActivityPhase = "thinking" | "writing" | "tool" | "compacting" | "retrying" | "working" | "model"

export interface SttStatusDTO {
  available: boolean
  engine: string | null
  language: string
  model: string
  detail: string
  whisperCpp: { ok: boolean; detail: string }
  fasterWhisper: { ok: boolean; detail: string }
  vad: { silero: boolean; deepFilterNet: boolean; detail: string }
}

export interface SttTranscriptionDTO {
  text: string
  engine: string
  vadMode: string
  denoised: boolean
  language: string
  model: string
  durationMs: number
}

export interface BackendHealth { ok: boolean; service?: string; version?: string }

export interface BackendStatus { running: boolean; ready?: boolean; transport?: string }
