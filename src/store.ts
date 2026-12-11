import { create } from "zustand"
import { medfex } from "./services"
import { createLogger, errorMessage } from "./services/logger"
import { loadPreferences, savePreferences, type Preferences } from "./preferences"
import type { Campaign } from "./types/promotion"

export type View =
  | { kind: "board" }
  | { kind: "new" }
  | { kind: "campaign"; id: string }

const VIEW_STORAGE_KEY = "medfex:view"

function loadView(): View {
  try {
    const raw = window.sessionStorage.getItem(VIEW_STORAGE_KEY)
    if (!raw) return { kind: "board" }
    const parsed = JSON.parse(raw) as View
    if (parsed?.kind === "campaign" && typeof parsed.id === "string" && parsed.id) return parsed
    if (parsed?.kind === "new") return parsed
    return { kind: "board" }
  } catch {
    return { kind: "board" }
  }
}

function saveView(view: View): void {
  try {
    window.sessionStorage.setItem(VIEW_STORAGE_KEY, JSON.stringify(view))
  } catch {
    return
  }
}

interface AppState {
  view: View
  campaigns: Campaign[]
  backendOk: boolean | null
  prefs: Preferences
  setView: (view: View) => void
  setPrefs: (patch: Partial<Preferences>) => void
  refreshCampaigns: () => Promise<void>
  refreshBackend: () => Promise<void>
}

const storeLog = createLogger("store")

export const useAppStore = create<AppState>((set, get) => ({
  view: loadView(),
  campaigns: [],
  backendOk: null,
  prefs: loadPreferences(),
  setPrefs: (patch) => {
    const next = { ...get().prefs, ...patch }
    savePreferences(next)
    storeLog.info(`preferencias actualizadas lang=${next.lang} theme=${next.theme} accent=${next.accent} density=${next.density}`)
    set({ prefs: next })
  },
  setView: (view) => {
    storeLog.info(`cambio de vista -> ${view.kind}${view.kind === "campaign" ? `:${view.id}` : ""}`)
    saveView(view)
    set({ view })
  },
  refreshCampaigns: async () => {
    const delays = [0, 400, 1_000, 2_000, 4_000]
    let lastErr: unknown = null
    for (const delay of delays) {
      if (delay > 0) await new Promise((r) => setTimeout(r, delay))
      try {
        storeLog.debug("refreshCampaigns: pidiendo campañas al backend")
        const list = await medfex.promotion.listCampaigns(15_000)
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
      const health = await medfex.catalog.health(10_000)
      storeLog.debug(`refreshBackend: health.ok=${Boolean(health.ok)}`)
      set({ backendOk: Boolean(health.ok) })
    } catch (err) {
      storeLog.debug("refreshBackend: sin conexión con el agente", errorMessage(err))
      set({ backendOk: false })
    }
  },
}))
