import { useCallback, useEffect, useState } from "react"
import { GitBranch, Plus, Rocket, Save } from "lucide-react"
import { Banner, EmptyState } from "../../components/primitives"
import { useI18n, type Dict } from "../../i18n"
import { medfex } from "../../services"
import { createLogger, errorMessage } from "../../services/logger"
import type { Campaign, Draft } from "../../types/promotion"

const STATUS_CLS: Record<string, string> = {
  draft: "chip-neutral", pending_approval: "chip-warn", approved: "chip-accent", published: "chip-ok", rejected: "chip-err",
}
function draftStatusText(t: Dict, status: string): string {
  switch (status) {
    case "draft": return t.statusDraft
    case "pending_approval": return t.draftStatusPending
    case "approved": return t.draftStatusApproved
    case "published": return t.draftStatusPublished
    case "rejected": return t.draftStatusRejected
    default: return status
  }
}

const draftsLog = createLogger("drafts")

export default function DraftsTab({ campaign }: { campaign: Campaign }) {
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [editBody, setEditBody] = useState("")
  const [variantFor, setVariantFor] = useState<string | null>(null)
  const [confirmingPublishID, setConfirmingPublishID] = useState<string | null>(null)
  const [variant, setVariant] = useState({ label: "B", title: "", body: "" })
  const [newDraft, setNewDraft] = useState({ channelID: campaign.channelIDs[0] ?? "", title: "", body: "" })
  const { t } = useI18n()

  const load = useCallback(async () => {
    try {
      const list = await medfex.promotion.listDrafts(campaign.id)
      draftsLog.debug(`borradores cargados en campaña ${campaign.id}: ${list.length}`)
      setDrafts(list)
    } catch (e) { draftsLog.warn("no se pudieron cargar los borradores", errorMessage(e)); setError(e instanceof Error ? e.message : t.genericError) }
  }, [campaign.id])

  useEffect(() => { void load() }, [load])

  async function act(fn: () => Promise<unknown>) {
    setError(null)
    try { await fn(); await load() } catch (e) { draftsLog.error("falló la acción sobre borradores", errorMessage(e)); setError(e instanceof Error ? e.message : t.genericError) }
  }

  return (
    <div className="pad" style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 900 }}>
      <div>
        <h2 className="section-title">{t.draftsTitle}</h2>
        <p className="muted" style={{ margin: 0 }}>{t.draftsSubtitle}</p>
      </div>
      {error && <Banner tone="err">{error}</Banner>}

      {drafts.length === 0 && <EmptyState title={t.emptyDraftsTitle}><p>{t.emptyDraftsDesc}</p></EmptyState>}

      {drafts.map((d) => (
        <article key={d.id} className="card" style={{ padding: 16 }}>
          <div className="toolbar">
            <span className="chip chip-accent">{d.channelID}</span>
            <span className={`chip ${STATUS_CLS[d.status] ?? "chip-neutral"}`}>{draftStatusText(t, d.status)}</span>
            {d.publishedUrl && <a href={d.publishedUrl} target="_blank" rel="noreferrer" className="mono" style={{ wordBreak: "break-all" }}>{d.publishedUrl}</a>}
            <span className="spacer" />
            <button className="btn btn-sm" onClick={() => { setEditing(d.id); setEditBody(d.body) }}>{t.edit}</button>
            <button className="btn btn-sm" onClick={() => setVariantFor(variantFor === d.id ? null : d.id)}><GitBranch size={13} /> {t.variantAB}</button>
            {confirmingPublishID === d.id ? (
              <>
                <span style={{ fontSize: 13, fontWeight: 600 }}>{t.confirmPublish}</span>
                <button className="btn btn-sm btn-primary" onClick={() => { setConfirmingPublishID(null); void act(() => medfex.promotion.approvePublish(campaign.id, d.id)) }}>
                  <Rocket size={13} /> {t.publishNow}
                </button>
                <button className="btn btn-sm" onClick={() => setConfirmingPublishID(null)}>{t.cancel}</button>
              </>
            ) : (
              <button className="btn btn-sm btn-primary" disabled={d.status === "published"} onClick={() => setConfirmingPublishID(d.id)}>
                <Rocket size={13} /> {t.publishNow}
              </button>
            )}
          </div>
          <h3 style={{ margin: "10px 0 6px", fontSize: 15 }}>{d.title}</h3>
          {editing === d.id ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <textarea className="textarea" rows={7} value={editBody} onChange={(e) => setEditBody(e.target.value)} aria-label={t.bodyLabel} />
              <div className="toolbar">
                <button className="btn btn-sm btn-primary" onClick={() => void act(async () => { await medfex.promotion.updateDraft(campaign.id, d.id, { body: editBody }); setEditing(null) })}>
                  <Save size={13} /> {t.save}
                </button>
                <button className="btn btn-sm" onClick={() => setEditing(null)}>{t.cancel}</button>
              </div>
            </div>
          ) : (
            <p style={{ margin: 0, whiteSpace: "pre-wrap", color: "var(--text-2)", fontSize: 13.5, lineHeight: 1.55 }}>{d.body}</p>
          )}
          {!!d.variants?.length && (
            <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="micro">{t.variantsLabel}</span>
              {d.variants.map((v, i) => (
                <div key={i} className="card" style={{ padding: "8px 12px", background: "var(--surface-2)", boxShadow: "none" }}>
                  <strong>{v.label}.</strong> {v.title}
                  <div className="muted" style={{ fontSize: 12.5 }}>{v.body.slice(0, 160)}{v.body.length > 160 ? "…" : ""}</div>
                </div>
              ))}
            </div>
          )}
          {variantFor === d.id && (
            <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
              <input className="input" placeholder={t.variantLabelPlaceholder} aria-label={t.variantLabelAria} value={variant.label} onChange={(e) => setVariant({ ...variant, label: e.target.value })} />
              <input className="input" placeholder={t.variantTitlePlaceholder} aria-label={t.variantTitleAria} value={variant.title} onChange={(e) => setVariant({ ...variant, title: e.target.value })} />
              <textarea className="textarea" rows={4} placeholder={t.variantBodyPlaceholder} aria-label={t.variantBodyAria} value={variant.body} onChange={(e) => setVariant({ ...variant, body: e.target.value })} />
              <div><button className="btn btn-sm btn-primary" onClick={() => void act(async () => { await medfex.promotion.addDraftVariant(campaign.id, d.id, variant); setVariantFor(null) })}><Plus size={13} /> {t.addVariant}</button></div>
            </div>
          )}
        </article>
      ))}

      <article className="card" style={{ padding: 16 }}>
        <h3 className="section-title" style={{ marginBottom: 10 }}>{t.newDraftTitle}</h3>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <input className="input" placeholder={t.draftChannelPlaceholder} aria-label={t.draftChannelAria} value={newDraft.channelID} onChange={(e) => setNewDraft({ ...newDraft, channelID: e.target.value })} />
          <input className="input" placeholder={t.draftTitlePlaceholder} aria-label={t.draftTitleAria} value={newDraft.title} onChange={(e) => setNewDraft({ ...newDraft, title: e.target.value })} />
          <textarea className="textarea" rows={4} placeholder={t.draftBodyPlaceholder} aria-label={t.bodyLabel} value={newDraft.body} onChange={(e) => setNewDraft({ ...newDraft, body: e.target.value })} />
          <div>
            <button className="btn btn-primary" disabled={!newDraft.title.trim() || !newDraft.body.trim()} onClick={() => void act(async () => { await medfex.promotion.createDraft(campaign.id, newDraft); setNewDraft({ ...newDraft, title: "", body: "" }) })}>
              <Plus size={14} /> {t.createDraft}
            </button>
          </div>
        </div>
      </article>
    </div>
  )
}
