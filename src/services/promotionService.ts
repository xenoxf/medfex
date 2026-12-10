import { api } from "./transport"
import { createLogger } from "./logger"

const promotionLog = createLogger("promotion")
import type { AppNotification, AssetTask, Campaign, CampaignBudget, CampaignReply, ChannelMetric, ConnectIntent, ConnectorPlatform, CopyWinner, Draft, HostingPlatformId, LandingSite, PromotionChannel, PromotionInput, ScheduledJob, ToolchainReport } from "../types/promotion"

/**
 * Caso de uso principal de Medfex en 4 verbos para la UI:
 *   1. startCampaign(input)                    -> crea workspace + sesión promoter (sin gastar modelo aún)
 *   2. sendKickoff(campaignID)                 -> el agente investiga y redacta borradores
 *   3. revisar borradores (listDrafts)         -> la persona lee/edita en la UI
 *   4. approvePublish(campaignID, draftID)     -> el agente publica ESE borrador (con confirmación en el submit)
 */
export const promotionService = {
  startCampaign: (input: PromotionInput) => {
    promotionLog.info("startCampaign", { appName: input.appName ?? null, autonomous: input.autonomous !== false, resources: input.resources?.length ?? 0, channels: input.channelIDs ?? "auto" })
    return api.post<Campaign>("/api/promotion/campaigns", input)
  },

  listCampaigns: () => api.get<Campaign[]>("/api/promotion/campaigns"),

  getCampaign: (campaignID: string) => api.get<Campaign>(`/api/promotion/campaigns/${campaignID}`),

  /** Dispara la primera tanda de trabajo del agente (prompt de arranque). */
  sendKickoff: (campaignID: string, text?: string) => {
    promotionLog.info(`sendKickoff campaña=${campaignID}${text ? "" : " (kickoff por defecto)"}`)
    return api.post<{ sessionID: string }>(`/api/promotion/campaigns/${campaignID}/prompt`, text ? { text } : {})
  },

  /** Mensaje libre extra a la sesión de la campaña. */
  sendMessage: (campaignID: string, text: string) => api.post(`/api/promotion/campaigns/${campaignID}/prompt`, { text }),

  listChannels: () => api.get<PromotionChannel[]>("/api/promotion/channels"),

  recommendedChannels: (input: PromotionInput) =>
    api.get<PromotionChannel[]>(
      `/api/promotion/channels/recommended?prompt=${encodeURIComponent(input.prompt)}&audience=${encodeURIComponent(input.audienceHint ?? "")}&app=${encodeURIComponent(input.appName ?? "")}`,
    ),

  listDrafts: (campaignID: string) => api.get<Draft[]>(`/api/promotion/campaigns/${campaignID}/drafts`),

  createDraft: (campaignID: string, draft: { channelID: string; title: string; body: string }) =>
    api.post<Draft>(`/api/promotion/campaigns/${campaignID}/drafts`, draft),

  updateDraft: (campaignID: string, draftID: string, patch: Partial<Draft>) =>
    api.patch<Draft>(`/api/promotion/campaigns/${campaignID}/drafts/${draftID}`, patch),

  /** Aprueba un borrador: el agente lo publica y verifica; la UI solo muestra el resultado. */
  approvePublish: (campaignID: string, draftID: string) => {
    promotionLog.info(`approvePublish campaña=${campaignID} borrador=${draftID}`)
    return api.post(`/api/promotion/campaigns/${campaignID}/drafts/${draftID}/approve`, {})
  },

  /** Plataformas completas con MCP+OAuth (Netlify/Vercel/Wix) para el botón "Conectar". */
  connectors: () => api.get<ConnectorPlatform[]>("/api/promotion/connectors"),

  /** Intent de conexión: la UI abre authUrl; OpenCode completa el OAuth del MCP al conectar. */
  connectIntent: (platform: HostingPlatformId) => api.post<ConnectIntent>(`/api/promotion/connectors/${platform}/connect-intent`, {}),

  /** Orden de vías para una plataforma (computer_use primero si el modelo resiste). */
  accessPaths: (platform: HostingPlatformId, computerUseReliable = true) =>
    api.get<{ platform: string; paths: string[] }>(`/api/promotion/connectors/${platform}/access-path?computerUseReliable=${computerUseReliable}`),

  /** Genera la landing del producto en el workspace de la campaña. */
  generateLanding: (campaignID: string) => api.post<LandingSite>(`/api/promotion/campaigns/${campaignID}/landing/generate`, {}),

  /** Despliega la landing en la plataforma elegida siguiendo la política de acceso. */
  deployLanding: (campaignID: string, platform: HostingPlatformId, computerUseReliable = true) =>
    api.post<{ site: LandingSite; accessPath: string; connectIntent?: ConnectIntent }>(`/api/promotion/campaigns/${campaignID}/landing/deploy`, { platform, computerUseReliable }),

  /** Calendario: reservas de cola de launch, revisión semanal y reposts programados. */
  schedules: (campaignID?: string) => api.get<ScheduledJob[]>(`/api/promotion/schedules${campaignID ? `?campaignID=${campaignID}` : ""}`),
  scheduleJob: (campaignID: string, job: { kind: string; channelID?: string; runAt?: number; inDays?: number; recurDays?: number; text?: string }) =>
    api.post<ScheduledJob>(`/api/promotion/campaigns/${campaignID}/schedules`, job),
  bookQueue: (campaignID: string, channelID: string, inDays: number) => api.post<ScheduledJob>(`/api/promotion/campaigns/${campaignID}/queues`, { channelID, inDays }),
  cancelSchedule: (jobID: string) => api.delete<ScheduledJob>(`/api/promotion/schedules/${jobID}`),

  /** Parte diario de la autonomía: qué se ejecutó, qué se publicó, qué se bloqueó. */
  notifications: (campaignID?: string, unreadOnly = false) =>
    api.get<AppNotification[]>(`/api/promotion/notifications?unread=${unreadOnly}${campaignID ? `&campaignID=${campaignID}` : ""}`),
  markNotificationRead: (id: string) => api.post(`/api/promotion/notifications/${id}/read`, {}),
  markAllNotificationsRead: (campaignID?: string) => api.post("/api/promotion/notifications/read-all", { campaignID }),

  /** Plan de assets por canal (qué existe, qué generar/capturar/grabar). */
  assetsPlan: (campaignID: string) => api.get<{ tasks: AssetTask[]; available: string[]; missing: number }>(`/api/promotion/campaigns/${campaignID}/assets/plan`),

  /** Bandeja única de comentarios entre canales + respuesta sugerida. */
  replies: (campaignID: string) => api.get<CampaignReply[]>(`/api/promotion/campaigns/${campaignID}/replies`),
  addReply: (campaignID: string, reply: { channelID: string; author?: string; text: string; url?: string }) => api.post<CampaignReply>(`/api/promotion/campaigns/${campaignID}/replies`, reply),
  suggestReply: (campaignID: string, replyID: string) => api.post<CampaignReply>(`/api/promotion/campaigns/${campaignID}/replies/${replyID}/suggest`, {}),

  /** Métricas y biblioteca: lo que funcionó ordena las próximas recomendaciones. */
  recordMetric: (metric: Omit<ChannelMetric, "ts">) => api.post<ChannelMetric>("/api/promotion/metrics", metric),
  copyLibrary: (channelID?: string) => api.get<CopyWinner[]>(`/api/promotion/copy-library${channelID ? `?channelID=${channelID}` : ""}`),
  saveCopyWinner: (winner: { channelID: string; title: string; body: string; performance?: string }) => api.post<CopyWinner>("/api/promotion/copy-library", winner),
  checkDuplicate: (input: { appUrl?: string; appName?: string; channelID: string; title: string }) => api.post("/api/promotion/publications/check", input),
  library: () => api.get("/api/promotion/library"),
  budget: (campaignID: string) => api.get<CampaignBudget>(`/api/promotion/campaigns/${campaignID}/budget`),
  setBudgetCap: (campaignID: string, capUsd: number) => api.post<CampaignBudget>(`/api/promotion/campaigns/${campaignID}/budget/cap`, { capUsd }),
  addDraftVariant: (campaignID: string, draftID: string, variant: { label: string; title: string; body: string }) =>
    api.post<Draft>(`/api/promotion/campaigns/${campaignID}/drafts/${draftID}/variants`, variant),

  /** Doctor completo: Node/Bun, Playwright, Computer Use, modelos, MCPs, plantilla, calendario. */
  doctor: () => api.get<{ ok: boolean; checks: Array<{ id: string; label: string; status: string; detail: string; fix?: string }>; generatedAt: number }>("/api/promotion/doctor"),

  /** Cuentas del producto creadas por el agente (contraseñas SIEMPRE redactadas). */
  accounts: (campaignID: string) => api.get<Array<{ channelID: string; username: string; email?: string; profileUrl?: string; passwordSet: boolean; createdAt: number }>>(`/api/promotion/campaigns/${campaignID}/accounts`),
  registerAccount: (campaignID: string, account: { channelID: string; username: string; email?: string; profileUrl?: string; password?: string }) =>
    api.post(`/api/promotion/campaigns/${campaignID}/accounts`, account),

  landingList: (campaignID: string) => api.get<LandingSite[]>(`/api/promotion/campaigns/${campaignID}/landing`),

  channelsHealth: (refresh = false) => api.get<Array<{ channelID: string; url: string; checkedAt: number; ok: boolean; httpStatus?: number; stale: boolean }>>(`/api/promotion/channels/health?refresh=${refresh}`),

  /** Estado de navegador/Computer Use/MCPs para enseñar avisos accionables en la UI. */
  toolchain: (campaignID?: string) => api.get<ToolchainReport>(`/api/promotion/toolchain${campaignID ? `?campaignID=${campaignID}` : ""}`),
}
