import Sidebar from "./components/Sidebar"
import { useAppStore } from "./store"
import BoardView from "./views/BoardView"
import NewCampaignView from "./views/NewCampaignView"
import CampaignView from "./views/CampaignView"
import ChannelsView from "./views/ChannelsView"
import ConnectorsView from "./views/ConnectorsView"
import SystemView from "./views/SystemView"

// Medfex — shell: sidebar izquierda | zona central que cambia de vista.
export default function App() {
  const view = useAppStore((s) => s.view)
  return (
    <div className="app-shell">
      <Sidebar />
      <main className="central">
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
