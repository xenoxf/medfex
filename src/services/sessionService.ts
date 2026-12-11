import { listen, type UnlistenFn } from "@tauri-apps/api/event"
import { api } from "./transport"
import { createLogger, errorMessage } from "./logger"
import type { AppEventEnvelope, BackendSession, PermissionRequestDTO } from "../types/backend"

const sessionLog = createLogger("sessions")

export const sessionService = {
  list: (params: { archived?: boolean; search?: string } = {}) =>
    api.get<BackendSession[]>(`/api/sessions?archived=${params.archived ? "true" : "false"}${params.search ? `&search=${encodeURIComponent(params.search)}` : ""}`),

  get: (sessionID: string) => api.get<BackendSession>(`/api/sessions/${encodeURIComponent(sessionID)}`),

  create: (input: { directory: string; title?: string; agent?: string }) => api.post<BackendSession>("/api/sessions", input),

  prompt: (sessionID: string, text: string) => api.post(`/api/sessions/${encodeURIComponent(sessionID)}/prompt`, { text }),

  interrupt: (sessionID: string) => api.post(`/api/sessions/${encodeURIComponent(sessionID)}/interrupt`, {}),

  remove: (sessionID: string) => api.delete(`/api/sessions/${encodeURIComponent(sessionID)}`),

  messages: (sessionID: string) => api.get<{ data: unknown[] }>(`/api/sessions/${encodeURIComponent(sessionID)}/messages?limit=100`),

  pendingPermissions: (sessionID: string) => api.get<PermissionRequestDTO[]>(`/api/sessions/${encodeURIComponent(sessionID)}/permissions`),

  replyPermission: (sessionID: string, requestID: string, decision: "once" | "always" | "reject") =>
    api.post(`/api/sessions/${encodeURIComponent(sessionID)}/permissions/${encodeURIComponent(requestID)}/reply`, { decision }),

  recentEvents: (limit = 100, since?: number) => api.get<AppEventEnvelope[]>(`/api/events/recent?limit=${limit}${since ? `&since=${since}` : ""}`),

  async onEvent(handler: (event: AppEventEnvelope) => void): Promise<UnlistenFn> {
    sessionLog.info("suscribiendo a eventos en vivo opencode://event")
    try {
      const unlisten = await listen<AppEventEnvelope>("opencode://event", (e) => handler(e.payload))
      sessionLog.info("suscripción a eventos activa")
      return () => {
        sessionLog.debug("cancelando suscripción a eventos")
        unlisten()
      }
    } catch (err) {
      sessionLog.error("no se pudo suscribir a eventos", errorMessage(err))
      throw err
    }
  },
}
