import { listen, type UnlistenFn } from "@tauri-apps/api/event"
import { api, inTauri, medfexApiBaseUrl, medfexApiToken } from "./transport"
import { createLogger, errorMessage } from "./logger"
import type { AppEventEnvelope, BackendSession, ModelRefDTO, PermissionRequestDTO, VisibleChatMessage, ActivityPhase } from "../types/backend"

const sessionLog = createLogger("sessions")

export interface SessionMessagesResult {
  data: VisibleChatMessage[]
  busy?: boolean
  activityPhase?: ActivityPhase | null
  activityTool?: string | null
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
      sessionLog.info("suscribiendo a eventos en vivo por SSE HTTP")
      const controller = new AbortController()
      const token = medfexApiToken()
      void (async () => {
        try {
          const res = await fetch(`${medfexApiBaseUrl()}/api/events`, {
            headers: token ? { authorization: `Bearer ${token}` } : {},
            signal: controller.signal,
          })
          if (!res.ok || !res.body) throw new Error(`SSE HTTP -> ${res.status}`)
          const reader = res.body.getReader()
          const decoder = new TextDecoder()
          let buffer = ""
          for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            buffer += decoder.decode(value, { stream: true })
            let separator = buffer.indexOf("\n\n")
            while (separator >= 0) {
              const block = buffer.slice(0, separator)
              buffer = buffer.slice(separator + 2)
              for (const line of block.split("\n")) {
                if (!line.startsWith("data:")) continue
                const raw = line.slice(5).trim()
                if (!raw) continue
                try {
                  const envelope = JSON.parse(raw) as AppEventEnvelope
                  if (envelope && typeof envelope === "object" && envelope.event != null) handler(envelope)
                } catch {
                  sessionLog.warn("evento SSE no válido ignorado")
                }
              }
              separator = buffer.indexOf("\n\n")
            }
          }
        } catch (err) {
          if (!controller.signal.aborted) sessionLog.error("se cortó el stream SSE HTTP", errorMessage(err))
        }
      })()
      return () => controller.abort()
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
