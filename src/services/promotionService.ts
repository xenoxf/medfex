import { api } from "./transport"
import { createLogger } from "./logger"

const promotionLog = createLogger("promotion")
import type { AppNotification, AppResource, AssetTask, Campaign, CampaignBudget, CampaignReply, ChannelMetric, ConnectIntent, ConnectorPlatform, CopyWinner, Draft, HostingPlatformId, LandingSite, PromotionChannel, PromotionInput, ScheduledJob, ToolchainReport } from "../types/promotion"

export const promotionService = {
  startCampaign: (input: PromotionInput) => {
    promotionLog.info("startCampaign", { targetName: input.targetName ?? input.appName ?? null, category: input.category ?? "auto", goal: input.goal ?? "auto", autonomous: input.autonomous !== false, resources: input.resources?.length ?? 0, channels: input.channelIDs ?? "auto" })
    return api.post<Campaign>("/api/promotion/campaigns", input)
  },

  listCampaigns: (timeoutMs?: number) => api.get<Campaign[]>("/api/promotion/campaigns", { timeoutMs }),

  getCampaign: (campaignID: string) => api.get<Campaign>(`/api/promotion/campaigns/${encodeURIComponent(campaignID)}`),

  sendKickoff: (campaignID: string, text?: string) => {
    promotionLog.info(`sendKickoff campaña=${encodeURIComponent(campaignID)}${text ? "" : " (kickoff por defecto)"}`)
    return api.post<{ sessionID: string }>(`/api/promotion/campaigns/${encodeURIComponent(campaignID)}/prompt`, text ? { text } : {})
  },

  sendMessage: (campaignID: string, text: string, attachments?: AppResource[]) => {
    if (attachments?.length) promotionLog.info(`sendMessage campaña=${campaignID} con ${attachments.length} adjunto(s): ${attachments.map((a) => a.path ?? a.label ?? "?").join(", ")}`)
    return api.post(`/api/promotion/campaigns/${encodeURIComponent(campaignID)}/prompt`, { text, attachments: attachments?.length ? attachments : undefined })
  },

  deleteCampaign: (campaignID: string) => {
    promotionLog.info(`deleteCampaign campaña=${campaignID}`)
    return api.delete<{ ok: true; id: string }>(`/api/promotion/campaigns/${encodeURIComponent(campaignID)}`)
  },

  listChannels: () => api.get<PromotionChannel[]>("/api/promotion/channels"),

  recommendedChannels: (input: PromotionInput) =>
    api.get<PromotionChannel[]>(
      `/api/promotion/channels/recommended?prompt=${encodeURIComponent(input.prompt)}&audience=${encodeURIComponent(input.audienceHint ?? "")}&app=${encodeURIComponent(input.appName ?? "")}&name=${encodeURIComponent(input.targetName ?? "")}&url=${encodeURIComponent(input.targetUrl ?? "")}&category=${encodeURIComponent(input.category ?? "")}&goal=${encodeURIComponent(input.goal ?? "")}&location=${encodeURIComponent(input.location ?? "")}`,
    ),

  listDrafts: (campaignID: string) => api.get<Draft[]>(`/api/promotion/campaigns/${encodeURIComponent(campaignID)}/drafts`),

  createDraft: (campaignID: string, draft: { channelID: string; title: string; body: string }) =>
    api.post<Draft>(`/api/promotion/campaigns/${encodeURIComponent(campaignID)}/drafts`, draft),

  updateDraft: (campaignID: string, draftID: string, patch: Partial<Draft>) =>
    api.patch<Draft>(`/api/promotion/campaigns/${encodeURIComponent(campaignID)}/drafts/${encodeURIComponent(draftID)}`, patch),

  approvePublish: (campaignID: string, draftID: string) => {
    promotionLog.info(`approvePublish campaña=${encodeURIComponent(campaignID)} borrador=${encodeURIComponent(draftID)}`)
    return api.post(`/api/promotion/campaigns/${encodeURIComponent(campaignID)}/drafts/${encodeURIComponent(draftID)}/approve`, {})
  },

  connectors: () => api.get<ConnectorPlatform[]>("/api/promotion/connectors"),

  connectIntent: (platform: HostingPlatformId) => api.post<ConnectIntent>(`/api/promotion/connectors/${encodeURIComponent(platform)}/connect-intent`, {}),

  accessPaths: (platform: HostingPlatformId, computerUseReliable = true) =>
    api.get<{ platform: string; paths: string[] }>(`/api/promotion/connectors/${encodeURIComponent(platform)}/access-path?computerUseReliable=${computerUseReliable}`),

  generateLanding: (campaignID: string) => api.post<LandingSite>(`/api/promotion/campaigns/${encodeURIComponent(campaignID)}/landing/generate`, {}),

  deployLanding: (campaignID: string, platform: HostingPlatformId, computerUseReliable = true) =>
    api.post<{ site: LandingSite; accessPath: string; connectIntent?: ConnectIntent }>(`/api/promotion/campaigns/${encodeURIComponent(campaignID)}/landing/deploy`, { platform, computerUseReliable }),

  schedules: (campaignID?: string) => api.get<ScheduledJob[]>(`/api/promotion/schedules${campaignID ? `?campaignID=${encodeURIComponent(campaignID)}` : ""}`),
  scheduleJob: (campaignID: string, job: { kind: string; channelID?: string; runAt?: number; inDays?: number; recurDays?: number; text?: string }) =>
    api.post<ScheduledJob>(`/api/promotion/campaigns/${encodeURIComponent(campaignID)}/schedules`, job),
  bookQueue: (campaignID: string, channelID: string, inDays: number) => api.post<ScheduledJob>(`/api/promotion/campaigns/${encodeURIComponent(campaignID)}/queues`, { channelID, inDays }),
  cancelSchedule: (jobID: string) => api.delete<ScheduledJob>(`/api/promotion/schedules/${encodeURIComponent(jobID)}`),

  notifications: (campaignID?: string, unreadOnly = false) =>
    api.get<AppNotification[]>(`/api/promotion/notifications?unread=${unreadOnly}${campaignID ? `&campaignID=${encodeURIComponent(campaignID)}` : ""}`),
  markNotificationRead: (id: string) => api.post(`/api/promotion/notifications/${encodeURIComponent(id)}/read`, {}),
  markAllNotificationsRead: (campaignID?: string) => api.post("/api/promotion/notifications/read-all", { campaignID }),

  assetsPlan: (campaignID: string) => api.get<{ tasks: AssetTask[]; available: string[]; missing: number }>(`/api/promotion/campaigns/${encodeURIComponent(campaignID)}/assets/plan`),

  replies: (campaignID: string) => api.get<CampaignReply[]>(`/api/promotion/campaigns/${encodeURIComponent(campaignID)}/replies`),
  addReply: (campaignID: string, reply: { channelID: string; author?: string; text: string; url?: string }) => api.post<CampaignReply>(`/api/promotion/campaigns/${encodeURIComponent(campaignID)}/replies`, reply),
  suggestReply: (campaignID: string, replyID: string) => api.post<CampaignReply>(`/api/promotion/campaigns/${encodeURIComponent(campaignID)}/replies/${encodeURIComponent(replyID)}/suggest`, {}),

  recordMetric: (metric: Omit<ChannelMetric, "ts">) => api.post<ChannelMetric>("/api/promotion/metrics", metric),
  copyLibrary: (channelID?: string) => api.get<CopyWinner[]>(`/api/promotion/copy-library${channelID ? `?channelID=${encodeURIComponent(channelID)}` : ""}`),
  saveCopyWinner: (winner: { channelID: string; title: string; body: string; performance?: string }) => api.post<CopyWinner>("/api/promotion/copy-library", winner),
  checkDuplicate: (input: { targetUrl?: string; targetName?: string; appUrl?: string; appName?: string; channelID: string; title: string }) => api.post("/api/promotion/publications/check", input),
  library: () => api.get("/api/promotion/library"),
  budget: (campaignID: string) => api.get<CampaignBudget>(`/api/promotion/campaigns/${encodeURIComponent(campaignID)}/budget`),
  setBudgetCap: (campaignID: string, capUsd: number) => api.post<CampaignBudget>(`/api/promotion/campaigns/${encodeURIComponent(campaignID)}/budget/cap`, { capUsd }),
  addDraftVariant: (campaignID: string, draftID: string, variant: { label: string; title: string; body: string }) =>
    api.post<Draft>(`/api/promotion/campaigns/${encodeURIComponent(campaignID)}/drafts/${encodeURIComponent(draftID)}/variants`, variant),

  doctor: () => api.get<{ ok: boolean; checks: Array<{ id: string; label: string; status: string; detail: string; fix?: string }>; generatedAt: number }>("/api/promotion/doctor"),

  accounts: (campaignID: string) => api.get<Array<{ channelID: string; username: string; email?: string; profileUrl?: string; passwordSet: boolean; createdAt: number }>>(`/api/promotion/campaigns/${encodeURIComponent(campaignID)}/accounts`),
  registerAccount: (campaignID: string, account: { channelID: string; username: string; email?: string; profileUrl?: string; password?: string }) =>
    api.post(`/api/promotion/campaigns/${encodeURIComponent(campaignID)}/accounts`, account),

  landingList: (campaignID: string) => api.get<LandingSite[]>(`/api/promotion/campaigns/${encodeURIComponent(campaignID)}/landing`),

  channelsHealth: (refresh = false) => api.get<Array<{ channelID: string; url: string; checkedAt: number; ok: boolean; httpStatus?: number; stale: boolean }>>(`/api/promotion/channels/health?refresh=${refresh}`),

  toolchain: (campaignID?: string) => api.get<ToolchainReport>(`/api/promotion/toolchain${campaignID ? `?campaignID=${encodeURIComponent(campaignID)}` : ""}`),
}
