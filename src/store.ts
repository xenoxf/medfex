import { create } from "zustand"
import { medfex } from "./services"
import { createLogger, errorMessage } from "./services/logger"
import type { Campaign } from "./types/promotion"

export type View =
  | { kind: "board" }
  | { kind: "new" }
  | { kind: "campaign"; id: string }
  | { kind: "channels" }
  | { kind: "connectors" }
  | { kind: "system" }

interface AppState {
  view: View
  campaigns: Campaign[]
  backendOk: boolean | null
  unreadNotifications: number
  setView: (view: View) => void
  refreshCampaigns: () => Promise<void>
  refreshBackend: () => Promise<void>
  refreshUnread: () => Promise<void>
}

const storeLog = createLogger("store")

export const useAppStore = create<AppState>((set) => ({
  view: { kind: "board" },
  campaigns: [],
  backendOk: null,
  unreadNotifications: 0,
  setView: (view) => {
    storeLog.info(`cambio de vista -> ${view.kind}${view.kind === "campaign" ? `:${view.id}` : ""}`)
    set({ view })
  },
  refreshCampaigns: async () => {
    storeLog.debug("refreshCampaigns: pidiendo campañas al backend")
    try {
      const list = await medfex.promotion.listCampaigns()
      storeLog.info(`refreshCampaigns: ${list.length} campañas, backend OK`)
      set({ campaigns: list, backendOk: true })
    } catch (err) {
      storeLog.warn("refreshCampaigns: backend no responde", errorMessage(err))
      set({ backendOk: false })
    }
  },
  refreshBackend: async () => {
    try {
      const health = await medfex.catalog.health()
      storeLog.debug(`refreshBackend: health.ok=${Boolean(health.ok)}`)
      set({ backendOk: Boolean(health.ok) })
    } catch (err) {
      storeLog.debug("refreshBackend: sin conexión con el backend", errorMessage(err))
      set({ backendOk: false })
    }
  },
  refreshUnread: async () => {
    try {
      const list = await medfex.promotion.notifications(undefined, true)
      storeLog.debug(`refreshUnread: ${list.length} notificaciones sin leer`)
      set({ unreadNotifications: list.length })
    } catch (err) {
      storeLog.debug("refreshUnread: sin backend todavía", errorMessage(err))
    }
  },
}))
