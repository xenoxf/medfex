import { useEffect, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from "react"
import { Plus, Trash2 } from "lucide-react"
import { Banner, EmptyState, SearchField, Skeleton, campaignTitle } from "../components/primitives"
import { useI18n, type Dict } from "../i18n"
import { useAppStore } from "../store"
import { medfex } from "../services"
import { createLogger, errorMessage } from "../services/logger"
import type { Campaign, CampaignStatus } from "../types/promotion"

const STATUS_CLS: Record<CampaignStatus, string> = {
  draft: "chip-neutral",
  researching: "chip-info",
  waiting: "chip-neutral",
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
    case "waiting": return t.statusWaiting
    case "ready_to_review": return t.statusReadyToReview
    case "approved": return t.statusApproved
    case "publishing": return t.statusPublishing
    case "done": return t.statusDone
    case "failed": return t.statusFailed
    case "archived": return t.statusArchived
    default: return String(status ?? "")
  }
}

const PAPER_TILTS = [-0.8, 0.6, -0.4, 0.9, -0.6]

function fmtDate(ts: number, locale: string): string {
  const date = new Date(ts)
  const options: Intl.DateTimeFormatOptions = date.getFullYear() === new Date().getFullYear()
    ? { day: "numeric", month: "short" }
    : { day: "numeric", month: "short", year: "numeric" }
  return date.toLocaleDateString(locale, options)
}

function PaperCard({ campaign, index, onOpen, onDelete }: { campaign: Campaign; index: number; onOpen: () => void; onDelete: () => void }) {
  const title = campaignTitle(campaign)
  const rawDesc = (campaign.input?.tagline ?? campaign.input?.prompt ?? "").trim()
  const desc = !rawDesc || rawDesc === title || (title.endsWith("…") && rawDesc.startsWith(title.slice(0, -1))) ? "" : rawDesc
  const { t, locale } = useI18n()
  const [confirming, setConfirming] = useState(false)
  const status = { text: statusText(t, campaign.status), cls: STATUS_CLS[campaign.status] ?? "chip-neutral" }
  const rotate = PAPER_TILTS[index % PAPER_TILTS.length]

  function stop(e: ReactMouseEvent) {
    e.stopPropagation()
  }

  function onCardKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (confirming) return
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault()
      onOpen()
    }
  }

  return (
    <div
      className="paper-note"
      style={{ ["--tilt" as string]: `${rotate}deg` }}
      role="button"
      tabIndex={0}
      aria-label={title}
      onClick={onOpen}
      onKeyDown={onCardKeyDown}
      title={rawDesc || undefined}
    >
      <div className="toolbar" style={{ gap: 6 }}>
        <span className={`chip ${status.cls}`} title={campaign.status === "waiting" ? t.statusWaitingHint : undefined}>{status.text}</span>
        <span className="spacer" />
        <span style={{ fontSize: 11.5, color: "var(--text-3)" }}>{fmtDate(campaign.createdAt, locale)}</span>
        {!confirming && (
          <button
            className="btn btn-ghost btn-sm"
            aria-label={t.deleteCampaignAria.replace("{name}", title)}
            title={t.deleteCampaign}
            onClick={(e) => { stop(e); setConfirming(true) }}
          >
            <Trash2 size={14} /> {t.deleteShort}
          </button>
        )}
      </div>
      <span className="paper-title">{title}</span>
      {desc && <p className="desc">{desc}</p>}
      {confirming ? (
        <div className="delete-confirm" role="group" aria-label={t.deleteCampaignConfirm} onClick={stop}>
          <span>{t.deleteCampaignConfirm}</span>
          <button className="btn btn-sm btn-primary" onClick={(e) => { stop(e); onDelete() }}>{t.deleteYes}</button>
          <button className="btn btn-sm" onClick={(e) => { stop(e); setConfirming(false) }}>{t.cancel}</button>
        </div>
      ) : campaign.input?.targetUrl ?? campaign.input?.appUrl ? (
        <div className="meta">
          <span className="mono">{(campaign.input?.targetUrl ?? campaign.input?.appUrl ?? "").replace(/^https?:\/\//, "").slice(0, 28)}</span>
        </div>
      ) : null}
    </div>
  )
}

const boardLog = createLogger("board")

export default function BoardView() {
  const campaigns = useAppStore((s) => s.campaigns)
  const backendOk = useAppStore((s) => s.backendOk)
  const refreshCampaigns = useAppStore((s) => s.refreshCampaigns)
  const setView = useAppStore((s) => s.setView)
  const [query, setQuery] = useState("")
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const { t } = useI18n()

  async function removeCampaign(campaign: Campaign) {
    const name = campaignTitle(campaign)
    boardLog.info(`borrando campaña ${campaign.id} (${name}) desde el tablero`)
    setDeleteError(null)
    try {
      await medfex.promotion.deleteCampaign(campaign.id)
      boardLog.info(`campaña ${campaign.id} (${name}) borrada`)
      await refreshCampaigns()
    } catch (err) {
      boardLog.error(`no se pudo borrar la campaña ${campaign.id} (${name})`, errorMessage(err))
      setDeleteError(t.deleteCampaignError)
    }
  }

  useEffect(() => {
    boardLog.debug("montando tablero: refresco de campañas")
    void refreshCampaigns()
  }, [refreshCampaigns])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return campaigns
    return campaigns.filter((c) =>
      [c.input?.targetName, c.input?.appName, c.input?.targetUrl, c.input?.appUrl, c.input?.prompt, c.input?.tagline, c.input?.location, c.slug].some((v) => v?.toLowerCase().includes(q)),
    )
  }, [campaigns, query])

  return (
    <div className="central-scroll">
      <h1 className="board-title">{t.boardTitle}</h1>

      <div className="board-head">
        <div style={{ flex: "1 1 220px", maxWidth: 520 }}>
          <SearchField
            value={query}
            onChange={setQuery}
            placeholder={t.searchCampaignsPlaceholder}
            label={t.searchCampaignsLabel}
            clearLabel={t.clearSearch}
          />
        </div>
        <span className="spacer" />
        <button className="btn btn-primary" onClick={() => setView({ kind: "new" })}>
          <Plus size={15} /> {t.newCampaign}
        </button>
      </div>

      {deleteError && (
        <div style={{ padding: "8px var(--gutter) 0" }}>
          <Banner tone="err">{deleteError}</Banner>
        </div>
      )}

      {backendOk === false && campaigns.length > 0 && (
        <div style={{ padding: "0 var(--gutter)" }}>
          <Banner tone="warn">
            <strong>{t.backendUnavailable}</strong>{" "}
            <span className="muted">{t.backendUnavailableHint}</span>
          </Banner>
        </div>
      )}

      {backendOk === null ? (
        <div className="notes-grid" role="status" aria-label={t.loadingCampaigns} aria-busy="true">
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <div
              key={index}
              className="paper-note paper-note-skeleton"
              style={{ ["--tilt" as string]: `${PAPER_TILTS[index % PAPER_TILTS.length]}deg` }}
              aria-hidden="true"
            >
              <div className="toolbar" style={{ gap: 6 }}>
                <Skeleton className="skeleton-chip" style={{ width: 76 }} />
                <span className="spacer" />
                <Skeleton className="skeleton-line" style={{ width: 34, height: 11 }} />
              </div>
              <Skeleton className="skeleton-title-line" style={{ width: "68%" }} />
              <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1 }}>
                <Skeleton className="skeleton-line" style={{ width: "92%" }} />
                <Skeleton className="skeleton-line" style={{ width: "80%" }} />
                <Skeleton className="skeleton-line" style={{ width: "58%" }} />
              </div>
              <Skeleton className="skeleton-line" style={{ width: "44%", height: 11 }} />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div style={{ padding: "26px var(--gutter)" }}>
          {campaigns.length === 0 && backendOk === false ? (
            <EmptyState title={t.backendUnavailable}>
              <p>{t.backendUnavailableHint}</p>
            </EmptyState>
          ) : campaigns.length === 0 ? (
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
            <PaperCard key={c.id} campaign={c} index={i} onOpen={() => setView({ kind: "campaign", id: c.id })} onDelete={() => void removeCampaign(c)} />
          ))}
        </div>
      )}
    </div>
  )
}
