export { api, apiRequest } from "./transport"
export { createLogger, errorMessage, log, type Logger, type LogLevel } from "./logger"
export { sessionService } from "./sessionService"
export { promotionService } from "./promotionService"
export { catalogService } from "./catalogService"
export { sttService, DictationRecorder, dictationCaptureSupported } from "./sttService"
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
