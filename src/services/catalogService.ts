import { api, inTauri } from "./transport"
import { createLogger } from "./logger"

const catalogLog = createLogger("catalog")
import type { AgentDTO, BackendHealth, BackendStatus, McpServerDTO, SkillDTO } from "../types/backend"

export const catalogService = {
  health: (timeoutMs?: number) => api.get<BackendHealth>("/health", { timeoutMs }),

  backendStatus: async (): Promise<BackendStatus> => {
    if (!inTauri()) {
      try {
        const health = await api.get<BackendHealth>("/health")
        return { running: true, ready: health.ok, transport: "http" }
      } catch {
        return { running: false, ready: false, transport: "http" }
      }
    }
    catalogLog.info("pidiendo backend_status a Tauri")
    const { invoke } = await import("@tauri-apps/api/core")
    const status = await invoke<BackendStatus>("backend_status")
    catalogLog.info("backend_status", status)
    return status
  },

  serverInfo: () => api.get<Record<string, unknown>>("/api/server/info"),

  agents: (directory?: string) => api.get<{ data: AgentDTO[] }>(`/api/agents${directory ? `?directory=${encodeURIComponent(directory)}` : ""}`),

  skills: (directory?: string) => api.get<{ data: SkillDTO[] }>(`/api/skills${directory ? `?directory=${encodeURIComponent(directory)}` : ""}`),

  models: (directory?: string) => api.get<{ data: unknown[] }>(`/api/models${directory ? `?directory=${encodeURIComponent(directory)}` : ""}`),

  defaultModel: (directory?: string) => api.get<unknown>(`/api/models/default${directory ? `?directory=${encodeURIComponent(directory)}` : ""}`),

  providers: (directory?: string) => api.get<{ data: unknown[] }>(`/api/providers${directory ? `?directory=${encodeURIComponent(directory)}` : ""}`),

  mcpServers: (directory?: string) => api.get<{ data: McpServerDTO[] }>(`/api/mcp${directory ? `?directory=${encodeURIComponent(directory)}` : ""}`),

  connectMcp: (server: string, directory?: string) => api.post(`/api/mcp/${encodeURIComponent(server)}/connect`, { directory }),
  disconnectMcp: (server: string, directory?: string) => api.post(`/api/mcp/${encodeURIComponent(server)}/disconnect`, { directory }),
}
