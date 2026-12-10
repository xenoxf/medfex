import { useEffect, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react"
import { ArrowLeft, CalendarClock, FileText, Image as ImageIcon, Inbox, MessagesSquare, RefreshCw, ScrollText } from "lucide-react"
import { EmptyState } from "../components/primitives"
import { useI18n, type Dict } from "../i18n"
import { medfex } from "../services"
import { createLogger, errorMessage } from "../services/logger"
import { useAppStore } from "../store"
import type { Campaign, CampaignStatus } from "../types/promotion"
import ChatTab from "./campaign/ChatTab"
import DraftsTab from "./campaign/DraftsTab"
import OverviewTab from "./campaign/OverviewTab"
import { AssetsTab, CalendarTab, InboxTab } from "./campaign/MoreTabs"

type TabId = "chat" | "drafts" | "overview" | "assets" | "inbox" | "calendar"

const STATUS_CLS: Record<CampaignStatus, string> = {
  draft: "chip-neutral",
  researching: "chip-info",
  ready_to_review: "chip-warn",
  approved: "chip-accent",
  publishing: "chip-accent",
  done: "chip-ok",
  failed: "chip-err",
  archived: "chip-neutral",
}

function statusText(t: Dict, status: CampaignStatus): string {
  switch (status) {
    case "draft": return t.statusDraft
    case "researching": return t.statusResearching
    case "ready_to_review": return t.statusReadyToReview
    case "approved": return t.statusApproved
    case "publishing": return t.statusPublishing
    case "done": return t.statusDone
    case "failed": return t.statusFailed
    case "archived": return t.statusArchived
  }
}

const campaignLog = createLogger("campaign")

export default function CampaignView({ campaignID }: { campaignID: string }) {
  const setView = useAppStore((s) => s.setView)
  const refreshCampaigns = useAppStore((s) => s.refreshCampaigns)
  const [campaign, setCampaign] = useState<Campaign | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<TabId>("chat")
  const { t } = useI18n()
  const TABS: Array<{ id: TabId; label: string; icon: ReactNode }> = [
    { id: "chat", label: t.tabChat, icon: <MessagesSquare size={14} /> },
    { id: "drafts", label: t.tabDrafts, icon: <FileText size={14} /> },
    { id: "overview", label: t.tabOverview, icon: <ScrollText size={14} /> },
    { id: "assets", label: t.tabAssets, icon: <ImageIcon size={14} /> },
    { id: "inbox", label: t.tabInbox, icon: <Inbox size={14} /> },
    { id: "calendar", label: t.tabCalendar, icon: <CalendarClock size={14} /> },
  ]

  async function load() {
    campaignLog.debug(`cargando campaña ${campaignID}`)
    try {
      const loaded = await medfex.promotion.getCampaign(campaignID)
      campaignLog.info(`campaña cargada ${campaignID} estado=${loaded.status} sesión=${loaded.sessionID ?? "sin sesión"}`)
      setCampaign(loaded)
      setError(null)
    } catch (e) {
      campaignLog.error(`no se pudo cargar la campaña ${campaignID}`, errorMessage(e))
      setError(e instanceof Error ? e.message : t.campaignLoadErrorTitle)
    }
  }

  useEffect(() => { void load() }, [campaignID])

  function onTabsKeyDown(e: ReactKeyboardEvent<HTMLElement>) {
    const current = TABS.findIndex((item) => item.id === tab)
    let nextIndex: number
    if (e.key === "ArrowRight") nextIndex = (current + 1) % TABS.length
    else if (e.key === "ArrowLeft") nextIndex = (current - 1 + TABS.length) % TABS.length
    else if (e.key === "Home") nextIndex = 0
    else if (e.key === "End") nextIndex = TABS.length - 1
    else return
    e.preventDefault()
    setTab(TABS[nextIndex].id)
    e.currentTarget.querySelectorAll<HTMLButtonElement>("[role='tab']")[nextIndex]?.focus()
  }

  if (error && !campaign) {
    return (
      <div className="pad">
        <button className="btn btn-ghost btn-sm" onClick={() => setView({ kind: "board" })}><ArrowLeft size={14} /> {t.campaigns}</button>
        <div style={{ marginTop: 16 }}>
          <EmptyState
            title={t.campaignLoadErrorTitle}
            action={<button className="btn btn-sm" onClick={() => setView({ kind: "board" })}><ArrowLeft size={14} /> {t.backToCampaigns}</button>}
          >
            <p>{error}</p>
          </EmptyState>
        </div>
      </div>
    )
  }
  if (!campaign) {
    return (
      <div className="pad" aria-label={t.campaignLoading}>
        <div className="skeleton" style={{ minHeight: 44, marginBottom: 14 }} />
        <div className="skeleton" />
      </div>
    )
  }

  const status = { text: statusText(t, campaign.status), cls: STATUS_CLS[campaign.status] }

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <div className="toolbar" style={{ padding: "14px var(--gutter) 8px" }}>
        <button className="btn btn-ghost btn-sm" onClick={() => { void refreshCampaigns(); setView({ kind: "board" }) }} aria-label={t.backToCampaigns}>
          <ArrowLeft size={14} />
        </button>
        <h1 style={{ fontSize: 18, fontWeight: 600, margin: 0 }}>{campaign.input.appName ?? campaign.slug}</h1>
        <span className={`chip ${status.cls}`}>{status.text}</span>
        <span className="spacer" />
        <button className="btn btn-sm" onClick={() => void load()}><RefreshCw size={13} /> {t.updateAction}</button>
      </div>

      <nav className="tabs" style={{ padding: "0 16px" }} role="tablist" aria-label={t.campaignSections} onKeyDown={onTabsKeyDown}>
        {TABS.map((t) => (
          <button key={t.id} id={`tab-${t.id}`} role="tab" aria-selected={tab === t.id} aria-controls={`panel-${t.id}`} tabIndex={tab === t.id ? 0 : -1} className={`tab${tab === t.id ? " active" : ""}`} onClick={() => { campaignLog.info(`pestaña -> ${t.id} (campaña ${campaignID})`); setTab(t.id) }}>
            {t.icon} {t.label}
          </button>
        ))}
      </nav>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", overflow: tab === "chat" ? "hidden" : undefined }}>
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
