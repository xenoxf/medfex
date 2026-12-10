import { api } from "./transport"
import type { Campaign, Draft, PromotionChannel, PromotionInput, ToolchainReport } from "../types/promotion"

/**
 * Caso de uso principal de Medfex en 4 verbos para la UI:
 *   1. startCampaign(input)                    -> crea workspace + sesión promoter (sin gastar modelo aún)
 *   2. sendKickoff(campaignID)                 -> el agente investiga y redacta borradores
 *   3. revisar borradores (listDrafts)         -> la persona lee/edita en la UI
 *   4. approvePublish(campaignID, draftID)     -> el agente publica ESE borrador (con confirmación en el submit)
 */
export const promotionService = {
  startCampaign: (input: PromotionInput) => api.post<Campaign>("/api/promotion/campaigns", input),

  listCampaigns: () => api.get<Campaign[]>("/api/promotion/campaigns"),

  getCampaign: (campaignID: string) => api.get<Campaign>(`/api/promotion/campaigns/${campaignID}`),

  /** Dispara la primera tanda de trabajo del agente (prompt de arranque). */
  sendKickoff: (campaignID: string, text?: string) => api.post<{ sessionID: string }>(`/api/promotion/campaigns/${campaignID}/prompt`, text ? { text } : {}),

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
  approvePublish: (campaignID: string, draftID: string) =>
    api.post(`/api/promotion/campaigns/${campaignID}/drafts/${draftID}/approve`, {}),

  /** Estado de navegador/Computer Use/MCPs para enseñar avisos accionables en la UI. */
  toolchain: (campaignID?: string) => api.get<ToolchainReport>(`/api/promotion/toolchain${campaignID ? `?campaignID=${campaignID}` : ""}`),
}
