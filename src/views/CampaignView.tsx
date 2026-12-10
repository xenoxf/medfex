import { useEffect, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react"
import { ArrowLeft, CalendarClock, FileText, Image as ImageIcon, Inbox, MessagesSquare, RefreshCw, ScrollText } from "lucide-react"
import { EmptyState } from "../components/primitives"
import { medfex } from "../services"
import { createLogger, errorMessage } from "../services/logger"
import { useAppStore } from "../store"
import type { Campaign, CampaignStatus } from "../types/promotion"
import ChatTab from "./campaign/ChatTab"
import DraftsTab from "./campaign/DraftsTab"
import OverviewTab from "./campaign/OverviewTab"
import { AssetsTab, CalendarTab, InboxTab } from "./campaign/MoreTabs"

type TabId = "chat" | "drafts" | "overview" | "assets" | "inbox" | "calendar"

const TABS: Array<{ id: TabId; label: string; icon: ReactNode }> = [
  { id: "chat", label: "Chat", icon: <MessagesSquare size={14} /> },
  { id: "drafts", label: "Borradores", icon: <FileText size={14} /> },
  { id: "overview", label: "Resumen", icon: <ScrollText size={14} /> },
  { id: "assets", label: "Assets", icon: <ImageIcon size={14} /> },
  { id: "inbox", label: "Inbox", icon: <Inbox size={14} /> },
  { id: "calendar", label: "Calendario", icon: <CalendarClock size={14} /> },
]

const STATUS_LABEL: Record<CampaignStatus, { text: string; cls: string }> = {
  draft: { text: "Borrador", cls: "chip-neutral" },
  researching: { text: "Trabajando", cls: "chip-info" },
  ready_to_review: { text: "Lista para revisar", cls: "chip-warn" },
  approved: { text: "Aprobada", cls: "chip-accent" },
  publishing: { text: "Publicando", cls: "chip-accent" },
  done: { text: "Completada", cls: "chip-ok" },
  failed: { text: "Falló", cls: "chip-err" },
  archived: { text: "Archivada", cls: "chip-neutral" },
}

const campaignLog = createLogger("campaign")

export default function CampaignView({ campaignID }: { campaignID: string }) {
  const setView = useAppStore((s) => s.setView)
  const refreshCampaigns = useAppStore((s) => s.refreshCampaigns)
  const [campaign, setCampaign] = useState<Campaign | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<TabId>("chat")

  async function load() {
    campaignLog.debug(`cargando campaña ${campaignID}`)
    try {
      const loaded = await medfex.promotion.getCampaign(campaignID)
      campaignLog.info(`campaña cargada ${campaignID} estado=${loaded.status} sesión=${loaded.sessionID ?? "sin sesión"}`)
      setCampaign(loaded)
      setError(null)
    } catch (e) {
      campaignLog.error(`no se pudo cargar la campaña ${campaignID}`, errorMessage(e))
      setError(e instanceof Error ? e.message : "No se pudo cargar la campaña")
    }
  }

  useEffect(() => { void load() }, [campaignID])

  function onTabsKeyDown(e: ReactKeyboardEvent<HTMLElement>) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return
    const current = TABS.findIndex((t) => t.id === tab)
    const nextIndex = (current + (e.key === "ArrowRight" ? 1 : -1) + TABS.length) % TABS.length
    e.preventDefault()
    setTab(TABS[nextIndex].id)
    e.currentTarget.querySelectorAll<HTMLButtonElement>("[role='tab']")[nextIndex]?.focus()
  }

  if (error && !campaign) {
    return (
      <div className="pad">
        <button className="btn btn-ghost btn-sm" onClick={() => setView({ kind: "board" })}><ArrowLeft size={14} /> Campañas</button>
        <div style={{ marginTop: 16 }}>
          <EmptyState
            title="No se pudo cargar la campaña"
            action={<button className="btn btn-sm" onClick={() => setView({ kind: "board" })}><ArrowLeft size={14} /> Volver a campañas</button>}
          >
            <p>{error}</p>
          </EmptyState>
        </div>
      </div>
    )
  }
  if (!campaign) {
    return (
      <div className="pad" aria-label="Cargando campaña">
        <div className="skeleton" style={{ minHeight: 44, marginBottom: 14 }} />
        <div className="skeleton" />
      </div>
    )
  }

  const status = STATUS_LABEL[campaign.status]

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <div className="toolbar" style={{ padding: "14px var(--gutter) 8px" }}>
        <button className="btn btn-ghost btn-sm" onClick={() => { void refreshCampaigns(); setView({ kind: "board" }) }} aria-label="Volver a campañas">
          <ArrowLeft size={14} />
        </button>
        <h1 style={{ fontSize: 18, fontWeight: 600, margin: 0 }}>{campaign.input.appName ?? campaign.slug}</h1>
        <span className={`chip ${status.cls}`}>{status.text}</span>
        <span className="spacer" />
        <button className="btn btn-sm" onClick={() => void load()}><RefreshCw size={13} /> Actualizar</button>
      </div>

      <nav className="tabs" style={{ padding: "0 16px" }} role="tablist" aria-label="Secciones de la campaña" onKeyDown={onTabsKeyDown}>
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={`tab${tab === t.id ? " active" : ""}`} onClick={() => { campaignLog.info(`pestaña -> ${t.id} (campaña ${campaignID})`); setTab(t.id) }}>
            {t.icon} {t.label}
          </button>
        ))}
      </nav>

      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", overflow: tab === "chat" ? "hidden" : undefined }}>
        {tab === "chat" && <ChatTab campaign={campaign} />}
        {tab !== "chat" && (
          <div className="central-scroll">
            {tab === "drafts" && <DraftsTab campaign={campaign} />}
            {tab === "overview" && <OverviewTab campaign={campaign} />}
            {tab === "assets" && <AssetsTab campaign={campaign} />}
            {tab === "inbox" && <InboxTab campaign={campaign} />}
            {tab === "calendar" && <CalendarTab campaign={campaign} />}
          </div>
        )}
      </div>
    </div>
  )
}
