import { useCallback, useEffect, useState } from "react"
import { GitBranch, Plus, Rocket, Save } from "lucide-react"
import { medfex } from "../../services"
import { createLogger, errorMessage } from "../../services/logger"
import type { Campaign, Draft } from "../../types/promotion"

const STATUS_CLS: Record<string, string> = {
  draft: "chip-neutral", pending_approval: "chip-warn", approved: "chip-accent", published: "chip-ok", rejected: "chip-err",
}
const STATUS_LABEL: Record<string, string> = {
  draft: "Borrador", pending_approval: "Pendiente", approved: "Aprobada", published: "Publicada", rejected: "Rechazada",
}

const draftsLog = createLogger("drafts")

export default function DraftsTab({ campaign }: { campaign: Campaign }) {
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [editBody, setEditBody] = useState("")
  const [variantFor, setVariantFor] = useState<string | null>(null)
  const [variant, setVariant] = useState({ label: "B", title: "", body: "" })
  const [newDraft, setNewDraft] = useState({ channelID: campaign.channelIDs[0] ?? "", title: "", body: "" })

  const load = useCallback(async () => {
    try {
      const list = await medfex.promotion.listDrafts(campaign.id)
      draftsLog.debug(`borradores cargados en campaña ${campaign.id}: ${list.length}`)
      setDrafts(list)
    } catch (e) { draftsLog.warn("no se pudieron cargar los borradores", errorMessage(e)); setError(e instanceof Error ? e.message : "Error") }
  }, [campaign.id])

  useEffect(() => { void load() }, [load])

  async function act(fn: () => Promise<unknown>) {
    setError(null)
    try { await fn(); await load() } catch (e) { draftsLog.error("falló la acción sobre borradores", errorMessage(e)); setError(e instanceof Error ? e.message : "Error") }
  }

  return (
    <div className="pad" style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 900 }}>
      <div>
        <h2 className="section-title">Borradores por canal</h2>
        <p className="muted" style={{ margin: 0 }}>Revisa y edita los textos del agente, o publícalos al momento.</p>
      </div>
      {error && <div className="card" style={{ padding: "10px 14px", borderColor: "var(--err)", background: "var(--err-soft)", color: "var(--err)" }}>{error}</div>}

      {drafts.length === 0 && <div className="empty-note">Aún no hay borradores. El agente los irá dejando aquí canal por canal.</div>}

      {drafts.map((d) => (
        <article key={d.id} className="card" style={{ padding: 16 }}>
          <div className="toolbar">
            <span className="chip chip-accent">{d.channelID}</span>
            <span className={`chip ${STATUS_CLS[d.status] ?? "chip-neutral"}`}>{STATUS_LABEL[d.status] ?? d.status}</span>
            {d.publishedUrl && <a href={d.publishedUrl} target="_blank" rel="noreferrer" className="mono" style={{ wordBreak: "break-all" }}>{d.publishedUrl}</a>}
            <span className="spacer" />
            <button className="btn btn-sm" onClick={() => { setEditing(d.id); setEditBody(d.body) }}>Editar</button>
            <button className="btn btn-sm" onClick={() => setVariantFor(variantFor === d.id ? null : d.id)}><GitBranch size={13} /> Variante A/B</button>
            <button className="btn btn-sm btn-primary" onClick={() => void act(() => medfex.promotion.approvePublish(campaign.id, d.id))}>
              <Rocket size={13} /> Publicar ahora
            </button>
          </div>
          <h3 style={{ margin: "10px 0 6px", fontSize: 15 }}>{d.title}</h3>
          {editing === d.id ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <textarea className="textarea" rows={7} value={editBody} onChange={(e) => setEditBody(e.target.value)} aria-label="Cuerpo del borrador" />
              <div className="toolbar">
                <button className="btn btn-sm btn-primary" onClick={() => void act(async () => { await medfex.promotion.updateDraft(campaign.id, d.id, { body: editBody }); setEditing(null) })}>
                  <Save size={13} /> Guardar
                </button>
                <button className="btn btn-sm" onClick={() => setEditing(null)}>Cancelar</button>
              </div>
            </div>
          ) : (
            <p style={{ margin: 0, whiteSpace: "pre-wrap", color: "var(--text-2)", fontSize: 13.5, lineHeight: 1.55 }}>{d.body}</p>
          )}
          {!!d.variants?.length && (
            <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="micro">Variantes A/B</span>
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
              <input className="input" placeholder="Etiqueta (ej. B)" aria-label="Etiqueta de la variante" value={variant.label} onChange={(e) => setVariant({ ...variant, label: e.target.value })} />
              <input className="input" placeholder="Título alternativo" aria-label="Título alternativo" value={variant.title} onChange={(e) => setVariant({ ...variant, title: e.target.value })} />
              <textarea className="textarea" rows={4} placeholder="Cuerpo alternativo" aria-label="Cuerpo alternativo" value={variant.body} onChange={(e) => setVariant({ ...variant, body: e.target.value })} />
              <div><button className="btn btn-sm btn-primary" onClick={() => void act(async () => { await medfex.promotion.addDraftVariant(campaign.id, d.id, variant); setVariantFor(null) })}><Plus size={13} /> Añadir variante</button></div>
            </div>
          )}
        </article>
      ))}

      <article className="card" style={{ padding: 16 }}>
        <h3 className="section-title" style={{ marginBottom: 10 }}>Nuevo borrador manual</h3>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <input className="input" placeholder="Canal (ej. dev.to)" aria-label="Canal del borrador" value={newDraft.channelID} onChange={(e) => setNewDraft({ ...newDraft, channelID: e.target.value })} />
          <input className="input" placeholder="Título" aria-label="Título del borrador" value={newDraft.title} onChange={(e) => setNewDraft({ ...newDraft, title: e.target.value })} />
          <textarea className="textarea" rows={4} placeholder="Cuerpo del post…" aria-label="Cuerpo del borrador" value={newDraft.body} onChange={(e) => setNewDraft({ ...newDraft, body: e.target.value })} />
          <div>
            <button className="btn btn-primary" disabled={!newDraft.title.trim() || !newDraft.body.trim()} onClick={() => void act(async () => { await medfex.promotion.createDraft(campaign.id, newDraft); setNewDraft({ ...newDraft, title: "", body: "" }) })}>
              <Plus size={14} /> Crear borrador
            </button>
          </div>
        </div>
      </article>
    </div>
  )
}
