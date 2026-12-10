import { useEffect, useMemo, useState } from "react"
import { CalendarClock, FileText, Plus } from "lucide-react"
import { Banner, EmptyState, SearchField } from "../components/primitives"
import { useI18n, type Dict } from "../i18n"
import { useAppStore } from "../store"
import { createLogger } from "../services/logger"
import type { Campaign, CampaignStatus } from "../types/promotion"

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

function fmtDate(ts: number, locale: string): string {
  return new Date(ts).toLocaleDateString(locale, { day: "numeric", month: "short" })
}

function PaperCard({ campaign, index, onOpen }: { campaign: Campaign; index: number; onOpen: () => void }) {
  const title = campaign.input.appName ?? campaign.slug
  const desc = campaign.input.tagline ?? campaign.input.prompt
  const { t, locale } = useI18n()
  const status = { text: statusText(t, campaign.status), cls: STATUS_CLS[campaign.status] }
  const rotate = [-0.8, 0.6, -0.4, 0.9, -0.6][index % 5]
  return (
    <button className="paper-note" style={{ ["--tilt" as string]: `${rotate}deg` }} onClick={onOpen} title={desc}>
      <div className="toolbar" style={{ gap: 6 }}>
        <span className={`chip ${status.cls}`}>{status.text}</span>
        <span className="spacer" />
        <span style={{ fontSize: 11.5, color: "var(--text-3)" }}>{fmtDate(campaign.createdAt, locale)}</span>
      </div>
      <span className="paper-title">{title}</span>
      <p className="desc">{desc}</p>
      <div className="meta">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><FileText size={12} /> {campaign.draftIDs.length} {campaign.draftIDs.length === 1 ? t.draftOne : t.draftsMany}</span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><CalendarClock size={12} /> {campaign.channelIDs.length} {campaign.channelIDs.length === 1 ? t.channelOne : t.channelsMany}</span>
        {campaign.input.appUrl && <span className="mono">{campaign.input.appUrl.replace(/^https?:\/\//, "").slice(0, 28)}</span>}
      </div>
    </button>
  )
}

const boardLog = createLogger("board")

export default function BoardView() {
  const campaigns = useAppStore((s) => s.campaigns)
  const backendOk = useAppStore((s) => s.backendOk)
  const refreshCampaigns = useAppStore((s) => s.refreshCampaigns)
  const setView = useAppStore((s) => s.setView)
  const [query, setQuery] = useState("")
  const { t } = useI18n()

  useEffect(() => {
    boardLog.debug("montando tablero: refresco de campañas")
    void refreshCampaigns()
  }, [refreshCampaigns])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return campaigns
    return campaigns.filter((c) =>
      [c.input.appName, c.input.prompt, c.input.tagline, c.slug].some((v) => v?.toLowerCase().includes(q)),
    )
  }, [campaigns, query])

  return (
    <div className="central-scroll">
      <h1 className="board-title">{t.boardTitle}</h1>

      <div className="board-head">
        <div style={{ flex: 1, maxWidth: 520 }}>
          <SearchField
            value={query}
            onChange={setQuery}
            placeholder={t.searchCampaignsPlaceholder}
            label={t.searchCampaignsLabel}
            clearLabel={t.clearSearch}
          />
        </div>
      </div>

      {backendOk === false && (
        <div style={{ padding: "0 var(--gutter)" }}>
          <Banner
            tone="warn"
            action={<button className="btn btn-sm" onClick={() => void refreshCampaigns()} aria-label={t.retryBackendLabel}>{t.retry}</button>}
          >
            <strong>{t.backendUnavailable}</strong>{" "}
            <span className="muted">{t.backendUnavailableHint}</span>
          </Banner>
        </div>
      )}

      {backendOk === null ? (
        <div className="notes-grid" aria-label={t.loadingCampaigns}>
          <div className="skeleton" />
          <div className="skeleton" />
        </div>
      ) : filtered.length === 0 ? (
        <div style={{ padding: "26px var(--gutter)" }}>
          {campaigns.length === 0 ? (
            <EmptyState
              title={t.emptyNoCampaignsTitle}
              action={
                <button className="btn btn-primary" onClick={() => setView({ kind: "new" })}>
                  <Plus size={15} /> {t.createFirstCampaign}
                </button>
              }
            >
              <p>{t.emptyNoCampaignsDesc}</p>
            </EmptyState>
          ) : (
            <EmptyState
              title={t.emptyNoResultsTitle}
              action={
                <button className="btn" onClick={() => setQuery("")}>
                  {t.clearSearch}
                </button>
              }
            >
              <p>{t.noMatchesFor} “{query.trim()}”.</p>
            </EmptyState>
          )}
        </div>
      ) : (
        <div className="notes-grid">
          {filtered.map((c, i) => (
            <PaperCard key={c.id} campaign={c} index={i} onOpen={() => setView({ kind: "campaign", id: c.id })} />
          ))}
        </div>
      )}
    </div>
  )
}
