/** DTOs que devuelve el backend (espejo de backend/src/types, sin acoplarse al SDK). */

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

/** Envelope que emite el puente Tauri por el evento "opencode://event". */
export interface AppEventEnvelope {
  type: string
  receivedAt: number
  event: { type: string; data?: Record<string, unknown> & { sessionID?: string }; [k: string]: unknown } | null
}

export interface BackendHealth { ok: boolean; service?: string; version?: string }
/** Estado del worker IPC interno (lo gestiona Rust; sin puerto ni token). */
export interface BackendStatus { running: boolean; ready?: boolean; transport?: string }
