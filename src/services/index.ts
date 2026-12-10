/**
 * Fachada del backend para la futura UI de Medfex.
 * Uso previsto (cuando se construya la pantalla, sin tocar más código):
 *
 *   import { medfex } from "./services"
 *   const campaign = await medfex.promotion.startCampaign({ prompt: "quiero que promociones mi app", appUrl, resources })
 *   await medfex.promotion.sendKickoff(campaign.id)
 *   const off = await medfex.sessions.onEvent((e) => render(e))
 *   const drafts = await medfex.promotion.listDrafts(campaign.id)
 *   await medfex.promotion.approvePublish(campaign.id, drafts[0].id)
 */
export { api, apiRequest } from "./transport"
export { createLogger, errorMessage, log, type Logger, type LogLevel } from "./logger"
export { sessionService } from "./sessionService"
export { promotionService } from "./promotionService"
export { catalogService } from "./catalogService"
export type * from "../types/backend"
export type * from "../types/promotion"

import { sessionService } from "./sessionService"
import { promotionService } from "./promotionService"
import { catalogService } from "./catalogService"

export const medfex = {
  sessions: sessionService,
  promotion: promotionService,
  catalog: catalogService,
} as const
