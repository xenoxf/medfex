import { useEffect } from "react"
import { useAppStore } from "./store"
import { createLogger } from "./services/logger"
import { applyPreferences } from "./preferences"
import BoardView from "./views/BoardView"
import NewCampaignView from "./views/NewCampaignView"
import CampaignView from "./views/CampaignView"

const appLog = createLogger("app-shell")

export default function App() {
  const view = useAppStore((s) => s.view)
  const refreshBackend = useAppStore((s) => s.refreshBackend)
  const refreshCampaigns = useAppStore((s) => s.refreshCampaigns)
  const prefs = useAppStore((s) => s.prefs)
  useEffect(() => {
    applyPreferences(prefs)
    appLog.debug(`preferencias aplicadas lang=${prefs.lang} theme=${prefs.theme} accent=${prefs.accent} density=${prefs.density}`)
  }, [prefs])
  useEffect(() => {
    appLog.info("arrancando la app: primer refresco del agente/campañas y polling cada 15s")
    void refreshBackend()
    void refreshCampaigns()
    const timer = setInterval(() => { void refreshBackend(); void refreshCampaigns() }, 15_000)
    return () => {
      appLog.debug("parando el polling del shell")
      clearInterval(timer)
    }
  }, [refreshBackend, refreshCampaigns])
  useEffect(() => {
    appLog.debug(`mostrando vista ${view.kind}${view.kind === "campaign" ? `:${view.id}` : ""}`)
  }, [view])
  return (
    <div className="app-shell">
      <main className="central">
        {view.kind === "board" && <BoardView />}
        {view.kind === "new" && <NewCampaignView />}
        {view.kind === "campaign" && <CampaignView campaignID={view.id} />}
      </main>
    </div>
  )
}
