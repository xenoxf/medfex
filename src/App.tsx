import { useEffect, useState } from "react"
import { Menu, Plus } from "lucide-react"
import Sidebar from "./components/Sidebar"
import { useAppStore } from "./store"
import { createLogger } from "./services/logger"
import BoardView from "./views/BoardView"
import NewCampaignView from "./views/NewCampaignView"
import CampaignView from "./views/CampaignView"
import ChannelsView from "./views/ChannelsView"
import ConnectorsView from "./views/ConnectorsView"
import SystemView from "./views/SystemView"

const appLog = createLogger("app-shell")

export default function App() {
  const view = useAppStore((s) => s.view)
  const setView = useAppStore((s) => s.setView)
  const [navOpen, setNavOpen] = useState(false)
  useEffect(() => {
    appLog.debug(`mostrando vista ${view.kind}${view.kind === "campaign" ? `:${view.id}` : ""}`)
  }, [view])
  return (
    <div className="app-shell">
      <Sidebar mobileOpen={navOpen} onClose={() => setNavOpen(false)} />
      <main className="central">
        <div className="mobile-topbar">
          <button className="btn btn-ghost btn-icon" onClick={() => { appLog.debug("abriendo navegación móvil"); setNavOpen(true) }} aria-label="Abrir navegación" aria-expanded={navOpen}>
            <Menu size={18} />
          </button>
          <span className="mobile-topbar-title">Medfex</span>
          <span className="spacer" />
          <button className="btn btn-primary btn-icon" onClick={() => setView({ kind: "new" })} aria-label="Nueva campaña">
            <Plus size={16} />
          </button>
        </div>
        {view.kind === "board" && <BoardView />}
        {view.kind === "new" && <NewCampaignView />}
        {view.kind === "campaign" && <CampaignView campaignID={view.id} />}
        {view.kind === "channels" && <ChannelsView />}
        {view.kind === "connectors" && <ConnectorsView />}
        {view.kind === "system" && <SystemView />}
      </main>
    </div>
  )
}
