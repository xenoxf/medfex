import { useEffect, useRef, useState } from "react"
import { Menu, Plus } from "lucide-react"
import Sidebar from "./components/Sidebar"
import { useAppStore } from "./store"
import { createLogger } from "./services/logger"
import { useI18n } from "./i18n"
import { applyPreferences } from "./preferences"
import BoardView from "./views/BoardView"
import NewCampaignView from "./views/NewCampaignView"
import CampaignView from "./views/CampaignView"
import ChannelsView from "./views/ChannelsView"
import ConnectorsView from "./views/ConnectorsView"
import SettingsView from "./views/SettingsView"
import SystemView from "./views/SystemView"

const appLog = createLogger("app-shell")

export default function App() {
  const view = useAppStore((s) => s.view)
  const setView = useAppStore((s) => s.setView)
  const prefs = useAppStore((s) => s.prefs)
  const { t } = useI18n()
  const [navOpen, setNavOpen] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    applyPreferences(prefs)
    appLog.debug(`preferencias aplicadas lang=${prefs.lang} theme=${prefs.theme} accent=${prefs.accent} density=${prefs.density}`)
  }, [prefs])
  useEffect(() => {
    appLog.debug(`mostrando vista ${view.kind}${view.kind === "campaign" ? `:${view.id}` : ""}`)
  }, [view])
  return (
    <div className="app-shell">
      <Sidebar mobileOpen={navOpen} onClose={() => setNavOpen(false)} menuButtonRef={menuButtonRef} />
      <main className="central">
        <div className="mobile-topbar">
          <button ref={menuButtonRef} className="btn btn-ghost btn-icon" onClick={() => { appLog.debug("abriendo navegación móvil"); setNavOpen(true) }} aria-label={t.openNavigation} aria-expanded={navOpen}>
            <Menu size={18} />
          </button>
          <span className="mobile-topbar-title">Medfex</span>
          <span className="spacer" />
          <button className="btn btn-primary btn-icon" onClick={() => setView({ kind: "new" })} aria-label={t.newCampaign}>
            <Plus size={16} />
          </button>
        </div>
        {view.kind === "board" && <BoardView />}
        {view.kind === "new" && <NewCampaignView />}
        {view.kind === "campaign" && <CampaignView campaignID={view.id} />}
        {view.kind === "channels" && <ChannelsView />}
        {view.kind === "connectors" && <ConnectorsView />}
        {view.kind === "system" && <SystemView />}
        {view.kind === "settings" && <SettingsView />}
      </main>
    </div>
  )
}
