import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react"
import { Bell, Compass, LayoutGrid, Megaphone, PanelLeftClose, PanelLeftOpen, Plug, Plus, Settings, Stethoscope, X } from "lucide-react"
import { useI18n } from "../i18n"
import { useAppStore, type View } from "../store"
import { createLogger } from "../services/logger"

const WIDTH_MIN = 200
const WIDTH_MAX = 340
const WIDTH_DEFAULT = 264
const STORAGE_KEY = "medfex:sidebar:v1"

interface SidebarPrefs { width: number; collapsed: boolean }

function NavItem({ active, onClick, icon, label, count, collapsed, unreadSuffix }: { active: boolean; onClick: () => void; icon: ReactNode; label: string; count?: number; collapsed: boolean; unreadSuffix: string }) {
  const accessible = count !== undefined && count > 0 ? `${label}, ${count} ${unreadSuffix}` : label
  return (
    <button
      className={`navitem${active ? " active" : ""}`}
      onClick={onClick}
      aria-label={accessible}
      aria-current={active ? "page" : undefined}
      title={collapsed ? accessible : undefined}
    >
      {icon}
      <span className="nav-label">{label}</span>
      {count !== undefined && count > 0 && <span className="count">{count}</span>}
    </button>
  )
}

function loadPrefs(): SidebarPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { width: WIDTH_DEFAULT, collapsed: false }
    const parsed = JSON.parse(raw) as Partial<SidebarPrefs>
    const width = typeof parsed.width === "number" && Number.isFinite(parsed.width)
      ? Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, parsed.width))
      : WIDTH_DEFAULT
    return { width, collapsed: Boolean(parsed.collapsed) }
  } catch {
    return { width: WIDTH_DEFAULT, collapsed: false }
  }
}

const sidebarLog = createLogger("sidebar")

export default function Sidebar({ mobileOpen, onClose, menuButtonRef }: { mobileOpen: boolean; onClose: () => void; menuButtonRef?: RefObject<HTMLButtonElement | null> }) {
  const view = useAppStore((s) => s.view)
  const setView = useAppStore((s) => s.setView)
  const backendOk = useAppStore((s) => s.backendOk)
  const unread = useAppStore((s) => s.unreadNotifications)
  const refreshBackend = useAppStore((s) => s.refreshBackend)
  const refreshUnread = useAppStore((s) => s.refreshUnread)
  const refreshCampaigns = useAppStore((s) => s.refreshCampaigns)
  const { t } = useI18n()
  const [prefs, setPrefs] = useState<SidebarPrefs>(loadPrefs)
  const closeRef = useRef<HTMLButtonElement>(null)
  const dragRef = useRef<{ startX: number; startW: number; pointerId: number } | null>(null)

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

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs)) } catch { return }
  }, [prefs])

  useEffect(() => {
    if (!mobileOpen) return
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeWithReturnFocus() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [mobileOpen, onClose])

  function startResize(e: ReactPointerEvent<HTMLDivElement>) {
    if (prefs.collapsed || e.button !== 0) return
    e.preventDefault()
    dragRef.current = { startX: e.clientX, startW: prefs.width, pointerId: e.pointerId }
    const handle = e.currentTarget
    try { handle.setPointerCapture(e.pointerId) } catch { return }
    const move = (ev: PointerEvent) => {
      const drag = dragRef.current
      if (!drag || ev.pointerId !== drag.pointerId) return
      const next = Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, drag.startW + (ev.clientX - drag.startX)))
      setPrefs((p) => ({ ...p, width: next }))
    }
    const up = (ev: PointerEvent) => {
      if (dragRef.current?.pointerId === ev.pointerId) {
        sidebarLog.debug(`sidebar redimensionada a ${prefs.width}px`)
        dragRef.current = null
      }
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", up)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", up)
  }

  function resizeByKeyboard(e: { key: string; preventDefault: () => void }) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
    e.preventDefault()
    const delta = e.key === "ArrowRight" ? 16 : -16
    setPrefs((p) => ({ ...p, width: Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, p.width + delta)) }))
  }

  function closeWithReturnFocus() {
    onClose()
    menuButtonRef?.current?.focus()
  }

  const go = (v: View) => { setView(v); closeWithReturnFocus() }
  const isBoardArea = view.kind === "board" || view.kind === "campaign" || view.kind === "new"
  const is = (kind: View["kind"]) => view.kind === kind
  const effectiveWidth = prefs.collapsed ? 68 : prefs.width

  return (
    <>
      {mobileOpen && <button className="nav-backdrop" aria-label={t.closeNavigation} onClick={closeWithReturnFocus} />}
      <aside
        className={`sidebar${prefs.collapsed && !mobileOpen ? " sidebar-is-collapsed" : ""}${mobileOpen ? " sidebar-open" : ""}`}
        style={{ ["--sidebar-w" as string]: `${effectiveWidth}px` }}
        aria-label={t.workspace}
      >
        <div
          className="sidebar-resize"
          role="separator"
          aria-orientation="vertical"
          aria-label={t.resizeSidebar}
          aria-valuemin={WIDTH_MIN}
          aria-valuemax={WIDTH_MAX}
          aria-valuenow={prefs.width}
          tabIndex={prefs.collapsed ? -1 : 0}
          title={t.resizeSidebarTitle}
          onPointerDown={startResize}
          onKeyDown={resizeByKeyboard}
        />
        <div className="brand">
          <div className="brand-mark"><Megaphone size={18} /></div>
          <div className="brand-text">
            <div className="brand-name">Medfex</div>
            <div className="brand-sub">{t.brandSub}</div>
          </div>
          <button
            ref={closeRef}
            className="btn btn-ghost btn-sm btn-icon sidebar-close"
            onClick={closeWithReturnFocus}
            aria-label={t.closeNavigation}
          >
            <X size={16} />
          </button>
          <button
            className="btn btn-ghost btn-sm btn-icon sidebar-toggle"
            onClick={() => { sidebarLog.debug(prefs.collapsed ? "expandiendo sidebar" : "colapsando sidebar a iconos"); setPrefs((p) => ({ ...p, collapsed: !p.collapsed })) }}
            aria-expanded={!prefs.collapsed}
            aria-label={prefs.collapsed ? t.expandSidebar : t.collapseSidebar}
            title={prefs.collapsed ? t.expand : t.collapse}
          >
            {prefs.collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        </div>

        <div style={{ padding: "0 10px" }}>
          <button
            className="btn btn-primary"
            style={{ width: "100%", justifyContent: "center", height: 34 }}
            onClick={() => go({ kind: "new" })}
            aria-label={t.newCampaign}
            title={prefs.collapsed ? t.newCampaign : undefined}
          >
            <Plus size={15} /> <span className="new-campaign-label">{t.newCampaign}</span>
          </button>
        </div>

        <nav aria-label={t.workspace}>
          <div className="side-section-label">{t.workspace}</div>
          <NavItem active={isBoardArea} icon={<LayoutGrid size={16} />} label={t.campaigns} collapsed={prefs.collapsed} unreadSuffix={t.unreadSuffix} onClick={() => go({ kind: "board" })} />
          <NavItem active={is("channels")} icon={<Compass size={16} />} label={t.channels} collapsed={prefs.collapsed} unreadSuffix={t.unreadSuffix} onClick={() => go({ kind: "channels" })} />
          <NavItem active={is("connectors")} icon={<Plug size={16} />} label={t.connectors} collapsed={prefs.collapsed} unreadSuffix={t.unreadSuffix} onClick={() => go({ kind: "connectors" })} />
          <NavItem active={is("system")} icon={<Stethoscope size={16} />} label={t.system} count={unread} collapsed={prefs.collapsed} unreadSuffix={t.unreadSuffix} onClick={() => go({ kind: "system" })} />
          <NavItem active={is("settings")} icon={<Settings size={16} />} label={t.settings} collapsed={prefs.collapsed} unreadSuffix={t.unreadSuffix} onClick={() => go({ kind: "settings" })} />
        </nav>

        <div className="side-footer">
          <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
            <span className={`status-dot${backendOk === null ? "" : backendOk ? " ok" : " bad"}`} />
            <span className="footer-label">{t.backendWord} {backendOk === null ? "…" : backendOk ? t.backendConnected : t.backendDisconnected}</span>
          </div>
          <button
            className="btn btn-ghost btn-sm"
            style={{ marginTop: 6, paddingLeft: 0 }}
            onClick={() => go({ kind: "system" })}
            aria-label={unread > 0 ? `${unread} ${t.notifications.toLowerCase()} ${t.unreadSuffix}` : t.notifications}
            title={prefs.collapsed ? t.notifications : undefined}
          >
            <Bell size={13} /> <span className="footer-label">{unread > 0 ? `${unread} ${t.unreadSuffix}` : t.notifications}</span>
          </button>
        </div>
      </aside>
    </>
  )
}
