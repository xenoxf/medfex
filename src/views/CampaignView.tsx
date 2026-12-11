import { useEffect, useState } from "react"
import { ArrowLeft, Loader2, Plus, Trash2 } from "lucide-react"
import { ChatComposerSkeleton, ChatMessagesSkeleton, EmptyState, Skeleton, campaignTitle } from "../components/primitives"
import { useI18n, type Dict } from "../i18n"
import { medfex } from "../services"
import { createLogger, errorMessage } from "../services/logger"
import { useAppStore } from "../store"
import type { Campaign, CampaignStatus } from "../types/promotion"
import CampaignChat from "./campaign/CampaignChat"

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

const campaignLog = createLogger("campaign")

export default function CampaignView({ campaignID }: { campaignID: string }) {
  const setView = useAppStore((s) => s.setView)
  const refreshCampaigns = useAppStore((s) => s.refreshCampaigns)
  const [campaign, setCampaign] = useState<Campaign | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const { t } = useI18n()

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

  useEffect(() => {
    void load()
    const timer = setInterval(() => { void load() }, 15_000)
    return () => clearInterval(timer)
  }, [campaignID])

  useEffect(() => {
    let cancelled = false
    let pending: ReturnType<typeof setTimeout> | null = null
    let unlisten: (() => void) | undefined
    medfex.sessions.onEvent((envelope) => {
      if (cancelled) return
      const ev = envelope.event
      const data = (ev?.data ?? {}) as Record<string, any>
      const type = envelope.type || ev?.type || ""
      if (!type || type === "backend.connected" || type.includes(".delta")) return
      if (data.sessionID && campaign?.sessionID && data.sessionID !== campaign.sessionID) return
      if (pending) clearTimeout(pending)
      pending = setTimeout(() => { if (!cancelled) void load() }, 600)
    }).then((fn) => { if (cancelled) fn(); else unlisten = fn }).catch((err) => campaignLog.warn("sin suscripción en vivo para la cabecera; sigo con la actualización automática", errorMessage(err)))
    return () => {
      cancelled = true
      if (pending) clearTimeout(pending)
      unlisten?.()
    }
  }, [campaignID, campaign?.sessionID])

  function backToCampaigns() {
    void refreshCampaigns()
    setView({ kind: "board" })
  }

  async function removeCampaign() {
    if (!campaign) return
    campaignLog.info(`borrando campaña ${campaign.id} desde su vista`)
    setDeleting(true)
    setDeleteError(null)
    try {
      await medfex.promotion.deleteCampaign(campaign.id)
      campaignLog.info(`campaña ${campaign.id} borrada; vuelvo al tablero`)
      await refreshCampaigns()
      setView({ kind: "board" })
    } catch (err) {
      campaignLog.error(`no se pudo borrar la campaña ${campaign.id}`, errorMessage(err))
      setDeleteError(t.deleteCampaignError)
      setDeleting(false)
    }
  }

  if (error && !campaign) {
    return (
      <div className="pad">
        <div className="toolbar">
          <button className="btn btn-ghost btn-sm" onClick={backToCampaigns}><ArrowLeft size={14} /> {t.campaigns}</button>
          <span className="spacer" />
          <button className="btn btn-primary btn-sm" onClick={() => setView({ kind: "new" })}><Plus size={14} /> {t.newCampaign}</button>
        </div>
        <div style={{ marginTop: 16 }}>
          <EmptyState
            title={t.campaignLoadErrorTitle}
            action={<button className="btn btn-sm" onClick={backToCampaigns}><ArrowLeft size={14} /> {t.backToCampaigns}</button>}
          >
            <p>{error}</p>
          </EmptyState>
        </div>
      </div>
    )
  }
  if (!campaign) {
    return (
      <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }} role="status" aria-label={t.campaignLoading} aria-busy="true">
        <div className="toolbar" style={{ padding: "14px var(--gutter) 10px" }} aria-hidden="true">
          <Skeleton className="skeleton-chip" style={{ width: 92 }} />
          <Skeleton className="skeleton-title-line" style={{ width: 180, maxWidth: "38vw" }} />
          <Skeleton className="skeleton-chip" style={{ width: 84 }} />
          <span className="spacer" />
          <Skeleton className="skeleton-chip" style={{ width: 112 }} />
          <Skeleton className="skeleton-chip" style={{ width: 34 }} />
        </div>
        <div className="chat-scroll">
          <ChatMessagesSkeleton />
        </div>
        <ChatComposerSkeleton />
      </div>
    )
  }

  const status = { text: statusText(t, campaign.status), cls: STATUS_CLS[campaign.status] ?? "chip-neutral" }

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <div className="toolbar" style={{ padding: "14px var(--gutter) 10px" }}>
        <button className="btn btn-ghost btn-sm" onClick={backToCampaigns} aria-label={t.backToCampaigns}>
          <ArrowLeft size={14} /> {t.campaigns}
        </button>
        <h1 style={{ fontSize: 18, fontWeight: 600, margin: 0 }} title={campaign.input?.prompt?.trim().split("\n")[0]?.trim() || campaignTitle(campaign)}>{campaignTitle(campaign)}</h1>
        <span className={`chip ${status.cls}`} title={campaign.status === "waiting" ? t.statusWaitingHint : undefined}>{status.text}</span>
        <span className="spacer" />
        {confirmingDelete ? (
          <>
            <span style={{ fontSize: 13, fontWeight: 600, color: "var(--err)" }}>{t.deleteCampaignConfirm}</span>
            <button className="btn btn-primary btn-sm" onClick={() => void removeCampaign()} disabled={deleting}>
              {deleting ? <Loader2 size={13} className="spin" /> : <Trash2 size={13} />} {t.deleteYes}
            </button>
            <button className="btn btn-sm" onClick={() => setConfirmingDelete(false)} disabled={deleting}>{t.cancel}</button>
          </>
        ) : (
          <button className="btn btn-sm" onClick={() => { campaignLog.info(`pidiendo confirmación para borrar la campaña ${campaign.id}`); setConfirmingDelete(true) }}>
            <Trash2 size={13} /> {t.deleteCampaign}
          </button>
        )}
        <button className="btn btn-primary btn-sm" onClick={() => setView({ kind: "new" })}>
          <Plus size={14} /> {t.newCampaign}
        </button>
      </div>
      {confirmingDelete && (
        <div style={{ padding: "0 var(--gutter) 8px", fontSize: 12.5, color: "var(--err)" }}>{t.deleteCampaignWarning}</div>
      )}
      {deleteError && (
        <div style={{ padding: "0 var(--gutter) 8px", fontSize: 13, color: "var(--err)" }} role="alert">{deleteError}</div>
      )}

      <CampaignChat campaign={campaign} />
    </div>
  )
}
