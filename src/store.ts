import { create } from "zustand"
import { medfex } from "./services"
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

export const useAppStore = create<AppState>((set) => ({
  view: { kind: "board" },
  campaigns: [],
  backendOk: null,
  unreadNotifications: 0,
  setView: (view) => set({ view }),
  refreshCampaigns: async () => {
    try {
      const list = await medfex.promotion.listCampaigns()
      set({ campaigns: list, backendOk: true })
    } catch {
      set({ backendOk: false })
    }
  },
  refreshBackend: async () => {
    try {
      const health = await medfex.catalog.health()
      set({ backendOk: Boolean(health.ok) })
    } catch {
      set({ backendOk: false })
    }
  },
  refreshUnread: async () => {
    try {
      const list = await medfex.promotion.notifications(undefined, true)
      set({ unreadNotifications: list.length })
    } catch { /* sin backend todavía */ }
  },
}))
