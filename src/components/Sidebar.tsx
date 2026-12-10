import { useEffect, type ReactNode } from "react"
import { Bell, Compass, LayoutGrid, Megaphone, Plug, Plus, Stethoscope } from "lucide-react"
import { useAppStore, type View } from "../store"
import { createLogger } from "../services/logger"

function NavItem({ active, onClick, icon, label, count }: { active: boolean; onClick: () => void; icon: ReactNode; label: string; count?: number }) {
  return (
    <button className={`navitem${active ? " active" : ""}`} onClick={onClick}>
      {icon}
      <span>{label}</span>
      {count !== undefined && count > 0 && <span className="count">{count}</span>}
    </button>
  )
}

const sidebarLog = createLogger("sidebar")

export default function Sidebar() {
  const view = useAppStore((s) => s.view)
  const setView = useAppStore((s) => s.setView)
  const backendOk = useAppStore((s) => s.backendOk)
  const unread = useAppStore((s) => s.unreadNotifications)
  const refreshBackend = useAppStore((s) => s.refreshBackend)
  const refreshUnread = useAppStore((s) => s.refreshUnread)
  const refreshCampaigns = useAppStore((s) => s.refreshCampaigns)

  useEffect(() => {
    sidebarLog.info("montando sidebar: primer refresco de backend/campañas y polling cada 15s")
    void refreshBackend()
    void refreshUnread()
    void refreshCampaigns()
    const t = setInterval(() => { void refreshBackend(); void refreshUnread() }, 15_000)
    return () => {
      sidebarLog.debug("desmontando sidebar: paro el polling")
      clearInterval(t)
    }
  }, [refreshBackend, refreshUnread, refreshCampaigns])

  const go = (v: View) => setView(v)
  const is = (kind: View["kind"]) => view.kind === kind

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark"><Megaphone size={18} /></div>
        <div>
          <div className="brand-name">Medfex</div>
          <div className="brand-sub">Tu app, promocionada sola</div>
        </div>
      </div>

      <div style={{ padding: "0 10px" }}>
        <button className="btn btn-primary" style={{ width: "100%", justifyContent: "center", height: 34 }} onClick={() => go({ kind: "new" })}>
          <Plus size={15} /> Nueva campaña
        </button>
      </div>

      <div className="side-section-label">Espacio de trabajo</div>
      <NavItem active={is("board")} icon={<LayoutGrid size={16} />} label="Campañas" onClick={() => go({ kind: "board" })} />
      <NavItem active={is("channels")} icon={<Compass size={16} />} label="Canales" onClick={() => go({ kind: "channels" })} />
      <NavItem active={is("connectors")} icon={<Plug size={16} />} label="Conectores" onClick={() => go({ kind: "connectors" })} />
      <NavItem active={is("system")} icon={<Stethoscope size={16} />} label="Sistema" onClick={() => go({ kind: "system" })} count={unread} />

      <div className="side-footer">
        <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
          <span className={`status-dot${backendOk === null ? "" : backendOk ? " ok" : " bad"}`} />
          Backend {backendOk === null ? "…" : backendOk ? "conectado" : "sin conexión"}
        </div>
        <button className="btn btn-ghost btn-sm" style={{ marginTop: 6, paddingLeft: 0 }} onClick={() => go({ kind: "system" })}>
          <Bell size={13} /> {unread > 0 ? `${unread} sin leer` : "Notificaciones"}
        </button>
      </div>
    </aside>
  )
}
