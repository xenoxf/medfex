import { listen, type UnlistenFn } from "@tauri-apps/api/event"
import { api, inTauri } from "./transport"
import { createLogger, errorMessage } from "./logger"
import type { AppEventEnvelope, BackendSession, ModelRefDTO, PermissionRequestDTO, VisibleChatMessage, ActivityPhase } from "../types/backend"

const sessionLog = createLogger("sessions")

export interface SessionMessagesResult {
  data: VisibleChatMessage[]
  busy?: boolean
  activityPhase?: ActivityPhase | null
  activityTool?: string | null
}

function subscribeSse(handler: (event: AppEventEnvelope) => void): UnlistenFn {
  sessionLog.info("suscribiendo a eventos en vivo por SSE (/api/events)")
  const source = new EventSource("/api/events")
  source.onmessage = (message) => {
    try {
      const parsed = JSON.parse(String(message.data)) as AppEventEnvelope
      if (parsed && typeof parsed === "object" && parsed.type && parsed.type !== "backend.connected") handler(parsed)
    } catch (err) {
      sessionLog.debug("evento SSE no interpretable; lo ignoro", errorMessage(err))
    }
  }
  source.onerror = () => {
    sessionLog.debug("SSE de eventos con error; el navegador reintentará solo y el chat sigue refrescando")
  }
  sessionLog.info("suscripción SSE a eventos activa")
  return () => {
    sessionLog.debug("cerrando suscripción SSE a eventos")
    source.close()
  }
}

export const sessionService = {
  list: (params: { archived?: boolean; search?: string } = {}) =>
    api.get<BackendSession[]>(`/api/sessions?archived=${params.archived ? "true" : "false"}${params.search ? `&search=${encodeURIComponent(params.search)}` : ""}`),

  get: (sessionID: string) => api.get<BackendSession>(`/api/sessions/${encodeURIComponent(sessionID)}`),

  create: (input: { directory: string; title?: string; agent?: string }) => api.post<BackendSession>("/api/sessions", input),

  prompt: (sessionID: string, text: string) => api.post(`/api/sessions/${encodeURIComponent(sessionID)}/prompt`, { text }),

  switchModel: (sessionID: string, model: ModelRefDTO) => api.post(`/api/sessions/${encodeURIComponent(sessionID)}/switch-model`, { model }),

  interrupt: (sessionID: string) => api.post(`/api/sessions/${encodeURIComponent(sessionID)}/interrupt`, {}),

  remove: (sessionID: string) => api.delete(`/api/sessions/${encodeURIComponent(sessionID)}`),

  messages: (sessionID: string) => api.get<SessionMessagesResult>(`/api/sessions/${encodeURIComponent(sessionID)}/messages?limit=100`),

  pendingPermissions: (sessionID: string) => api.get<PermissionRequestDTO[]>(`/api/sessions/${encodeURIComponent(sessionID)}/permissions`),

  replyPermission: (sessionID: string, requestID: string, decision: "once" | "always" | "reject") =>
    api.post(`/api/sessions/${encodeURIComponent(sessionID)}/permissions/${encodeURIComponent(requestID)}/reply`, { decision }),

  recentEvents: (limit = 100, since?: number) => api.get<AppEventEnvelope[]>(`/api/events/recent?limit=${limit}${since ? `&since=${since}` : ""}`),

  async onEvent(handler: (event: AppEventEnvelope) => void): Promise<UnlistenFn> {
    if (!inTauri()) {
      sessionLog.info("fuera de Tauri: uso SSE para los eventos en vivo en vez del puente de escritorio")
      return subscribeSse(handler)
    }
    sessionLog.info("suscribiendo a eventos en vivo opencode://event")
    try {
      const unlisten = await listen<AppEventEnvelope>("opencode://event", (e) => handler(e.payload))
      sessionLog.info("suscripción a eventos activa")
      return () => {
        sessionLog.debug("cancelando suscripción a eventos")
        unlisten()
      }
    } catch (err) {
      sessionLog.error("no se pudo suscribir a eventos por Tauri", errorMessage(err))
      throw err
    }
  },
}
