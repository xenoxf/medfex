import { useEffect, useState } from "react"
import { ArrowLeft, Plus, RefreshCw } from "lucide-react"
import { EmptyState } from "../components/primitives"
import { useI18n, type Dict } from "../i18n"
import { medfex } from "../services"
import { createLogger, errorMessage } from "../services/logger"
import { useAppStore } from "../store"
import type { Campaign, CampaignStatus } from "../types/promotion"
import CampaignChat from "./campaign/CampaignChat"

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
    default: return String(status ?? "")
  }
}

const campaignLog = createLogger("campaign")

export default function CampaignView({ campaignID }: { campaignID: string }) {
  const setView = useAppStore((s) => s.setView)
  const refreshCampaigns = useAppStore((s) => s.refreshCampaigns)
  const [campaign, setCampaign] = useState<Campaign | null>(null)
  const [error, setError] = useState<string | null>(null)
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

  useEffect(() => { void load() }, [campaignID])

  function backToCampaigns() {
    void refreshCampaigns()
    setView({ kind: "board" })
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
      <div className="pad" aria-label={t.campaignLoading}>
        <div className="skeleton" style={{ minHeight: 44, marginBottom: 14 }} />
        <div className="skeleton" />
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
        <h1 style={{ fontSize: 18, fontWeight: 600, margin: 0 }}>{campaign.input?.appName ?? campaign.slug}</h1>
        <span className={`chip ${status.cls}`}>{status.text}</span>
        <span className="spacer" />
        <button className="btn btn-primary btn-sm" onClick={() => setView({ kind: "new" })}>
          <Plus size={14} /> {t.newCampaign}
        </button>
        <button className="btn btn-sm btn-icon" onClick={() => void load()} aria-label={t.updateAction} title={t.updateAction}>
          <RefreshCw size={14} />
        </button>
      </div>

      <CampaignChat campaign={campaign} />
    </div>
  )
}
