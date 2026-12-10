import { create } from "zustand"
import { medfex } from "./services"
import { createLogger, errorMessage } from "./services/logger"
import { loadPreferences, savePreferences, type Preferences } from "./preferences"
import type { Campaign } from "./types/promotion"

export type View =
  | { kind: "board" }
  | { kind: "new" }
  | { kind: "campaign"; id: string }
  | { kind: "channels" }
  | { kind: "connectors" }
  | { kind: "system" }
  | { kind: "settings" }

interface AppState {
  view: View
  campaigns: Campaign[]
  backendOk: boolean | null
  unreadNotifications: number
  prefs: Preferences
  setView: (view: View) => void
  setPrefs: (patch: Partial<Preferences>) => void
  refreshCampaigns: () => Promise<void>
  refreshBackend: () => Promise<void>
  refreshUnread: () => Promise<void>
}

const storeLog = createLogger("store")

export const useAppStore = create<AppState>((set, get) => ({
  view: { kind: "board" },
  campaigns: [],
  backendOk: null,
  unreadNotifications: 0,
  prefs: loadPreferences(),
  setPrefs: (patch) => {
    const next = { ...get().prefs, ...patch }
    savePreferences(next)
    storeLog.info(`preferencias actualizadas lang=${next.lang} theme=${next.theme} accent=${next.accent} density=${next.density}`)
    set({ prefs: next })
  },
  setView: (view) => {
    storeLog.info(`cambio de vista -> ${view.kind}${view.kind === "campaign" ? `:${view.id}` : ""}`)
    set({ view })
  },
  refreshCampaigns: async () => {
    const delays = [0, 400, 1_000, 2_000, 4_000]
    let lastErr: unknown = null
    for (const delay of delays) {
      if (delay > 0) await new Promise((r) => setTimeout(r, delay))
      try {
        storeLog.debug("refreshCampaigns: pidiendo campañas al backend")
        const list = await medfex.promotion.listCampaigns()
        storeLog.info(`refreshCampaigns: ${list.length} campañas, backend OK`)
        set({ campaigns: list, backendOk: true })
        return
      } catch (err) {
        lastErr = err
        storeLog.debug("refreshCampaigns: backend aún no responde, reintentando", errorMessage(err))
      }
    }
    storeLog.warn("refreshCampaigns: backend no responde tras reintentos", errorMessage(lastErr))
    set({ backendOk: false })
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
