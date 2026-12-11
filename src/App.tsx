import { Component, useEffect, type ReactNode } from "react"
import { useAppStore } from "./store"
import { medfex } from "./services"
import { createLogger, errorMessage } from "./services/logger"
import { applyPreferences } from "./preferences"
import { useI18n } from "./i18n"
import { EmptyState } from "./components/primitives"
import BoardView from "./views/BoardView"
import NewCampaignView from "./views/NewCampaignView"
import CampaignView from "./views/CampaignView"

const appLog = createLogger("app-shell")

class ViewErrorBoundary extends Component<{ title: string; desc: string; reloadLabel: string; children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false }

  static getDerivedStateFromError(): { crashed: boolean } {
    return { crashed: true }
  }

  componentDidCatch(error: unknown): void {
    appLog.error("una vista se rompió renderizando; muestro la tarjeta de recuperación en vez de la pantalla en blanco", errorMessage(error))
  }

  render(): ReactNode {
    if (this.state.crashed) {
      return (
        <div className="pad">
          <EmptyState
            title={this.props.title}
            action={<button className="btn btn-primary" onClick={() => window.location.reload()}>{this.props.reloadLabel}</button>}
          >
            <p>{this.props.desc}</p>
          </EmptyState>
        </div>
      )
    }
    return this.props.children
  }
}

export default function App() {
  const view = useAppStore((s) => s.view)
  const refreshBackend = useAppStore((s) => s.refreshBackend)
  const refreshCampaigns = useAppStore((s) => s.refreshCampaigns)
  const prefs = useAppStore((s) => s.prefs)
  const { t } = useI18n()
  useEffect(() => {
    applyPreferences(prefs)
    appLog.debug(`preferencias aplicadas lang=${prefs.lang} theme=${prefs.theme} accent=${prefs.accent} density=${prefs.density}`)
  }, [prefs])
  useEffect(() => {
    appLog.info("arrancando la app: primer refresco del agente/campañas, eventos en vivo y respaldo cada 15s")
    void refreshBackend()
    void refreshCampaigns()
    const timer = setInterval(() => { void refreshBackend(); void refreshCampaigns() }, 15_000)
    let cancelled = false
    let pending: ReturnType<typeof setTimeout> | null = null
    let unlisten: (() => void) | undefined
    medfex.sessions.onEvent((envelope) => {
      if (cancelled) return
      const type = envelope.type || envelope.event?.type || ""
      if (!type || type === "backend.connected" || type.includes(".delta")) return
      if (pending) clearTimeout(pending)
      pending = setTimeout(() => { if (!cancelled) void refreshCampaigns() }, 800)
    }).then((fn) => { if (cancelled) fn(); else unlisten = fn }).catch((err) => appLog.warn("sin suscripción en vivo en el shell; sigo con la actualización automática", errorMessage(err)))
    return () => {
      appLog.debug("parando la actualización automática del shell")
      cancelled = true
      if (pending) clearTimeout(pending)
      unlisten?.()
      clearInterval(timer)
    }
  }, [refreshBackend, refreshCampaigns])
  useEffect(() => {
    appLog.debug(`mostrando vista ${view.kind}${view.kind === "campaign" ? `:${view.id}` : ""}`)
  }, [view])
  return (
    <div className="app-shell">
      <main className="central">
        <ViewErrorBoundary key={view.kind === "campaign" ? `campaign:${view.id}` : view.kind} title={t.crashTitle} desc={t.crashDesc} reloadLabel={t.crashReload}>
          {view.kind === "board" && <BoardView />}
          {view.kind === "new" && <NewCampaignView />}
          {view.kind === "campaign" && <CampaignView campaignID={view.id} />}
        </ViewErrorBoundary>
      </main>
    </div>
  )
}
