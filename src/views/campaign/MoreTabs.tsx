import { useCallback, useEffect, useState } from "react"
import { CalendarClock, Camera, ImagePlus, Inbox, Loader2, Sparkles, Trash2, Video } from "lucide-react"
import { EmptyState } from "../../components/primitives"
import { medfex } from "../../services"
import { createLogger, errorMessage } from "../../services/logger"
import type { AssetTask, Campaign, CampaignReply, ScheduledJob } from "../../types/promotion"

const ACTION_LABEL: Record<AssetTask["action"], string> = {
  existing: "Ya existe", generate: "Generar imagen", capture: "Capturar de la app", record: "Grabar video",
}

const moreTabsLog = createLogger("campaign-tabs")

export function AssetsTab({ campaign }: { campaign: Campaign }) {
  const [plan, setPlan] = useState<{ tasks: AssetTask[]; available: string[]; missing: number } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const plan = await medfex.promotion.assetsPlan(campaign.id)
      moreTabsLog.debug(`plan de assets en campaña ${campaign.id}: ${plan.tasks.length} tareas, ${plan.missing} faltan`)
      setPlan(plan)
    } catch (e) { moreTabsLog.warn("no se pudo calcular el plan de assets", errorMessage(e)); setError(e instanceof Error ? e.message : "Error") }
  }, [campaign.id])
  useEffect(() => { void load() }, [load])

  if (error) return <div className="pad"><EmptyState title="No se pudieron cargar los assets."><p>{error}</p></EmptyState></div>
  if (!plan) return <div className="pad muted"><Loader2 size={15} className="spin" /> Calculando el plan de assets…</div>

  return (
    <div className="pad" style={{ maxWidth: 900, display: "flex", flexDirection: "column", gap: 14 }}>
      <div>
        <h2 className="section-title">Assets por canal</h2>
        <p className="muted" style={{ margin: 0 }}>Disponibles: {plan.available.length || "ninguno"} · Faltan: {plan.missing}</p>
      </div>
      {plan.available.length > 0 && (
        <div className="toolbar">{plan.available.map((f) => <span key={f} className="chip chip-neutral mono">{f}</span>)}</div>
      )}
      <div style={{ display: "flex", flexDirection: "column" }}>
        {plan.tasks.map((t, i) => (
          <div key={i} className="row-item" style={{ borderBottom: "1px solid var(--border)", borderRadius: 0 }}>
            {t.action === "record" ? <Video size={15} style={{ color: "var(--text-2)" }} />
              : t.action === "generate" ? <Sparkles size={15} style={{ color: "var(--accent)" }} />
              : t.action === "capture" ? <Camera size={15} style={{ color: "var(--text-2)" }} />
              : <ImagePlus size={15} style={{ color: "var(--ok)" }} />}
            <span className="chip chip-neutral">{t.kind}</span>
            <span style={{ flex: 1 }}>{t.spec}{t.channelID && <span className="muted"> · {t.channelID}</span>}</span>
            <span className={`chip ${t.action === "existing" ? "chip-ok" : "chip-warn"}`}>{ACTION_LABEL[t.action]}{t.path ? ` · ${t.path}` : ""}</span>
          </div>
        ))}
        {plan.tasks.length === 0 && <EmptyState title="Elige canales en la campaña para ver el plan de assets." />}
      </div>
    </div>
  )
}

const REPLY_CLS: Record<string, string> = { new: "chip-info", suggested: "chip-accent", sent: "chip-ok", ignored: "chip-neutral" }
const REPLY_LABEL: Record<string, string> = { new: "Nuevo", suggested: "Sugerida", sent: "Enviada", ignored: "Ignorada" }
const JOB_LABEL: Record<string, string> = { pending: "Pendiente", done: "Hecha", failed: "Falló", cancelled: "Cancelada" }

export function InboxTab({ campaign }: { campaign: Campaign }) {
  const [replies, setReplies] = useState<CampaignReply[]>([])
  const [form, setForm] = useState({ channelID: campaign.channelIDs[0] ?? "", author: "", text: "" })
  const [busyID, setBusyID] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const list = await medfex.promotion.replies(campaign.id)
      moreTabsLog.debug(`inbox en campaña ${campaign.id}: ${list.length} comentarios`)
      setReplies(list)
    } catch (e) { moreTabsLog.debug("inbox no disponible", errorMessage(e)) }
  }, [campaign.id])
  useEffect(() => { void load() }, [load])

  async function mark(id: string, status: string) {
    moreTabsLog.info(`pidiendo respuesta sugerida para el comentario ${id} (campaña ${campaign.id})`)
    try { await medfex.promotion.suggestReply(campaign.id, id) } catch (e) { moreTabsLog.warn("no se pudo sugerir respuesta", errorMessage(e)) }
    void load()
    void status
  }

  return (
    <div className="pad" style={{ maxWidth: 900, display: "flex", flexDirection: "column", gap: 14 }}>
      <div>
        <h2 className="section-title">Bandeja de respuestas</h2>
        <p className="muted" style={{ margin: 0 }}>Comentarios de todos los canales, con respuesta sugerida.</p>
      </div>

      {replies.length === 0 && <EmptyState title="Sin comentarios todavía." />}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {replies.map((r) => (
          <article key={r.id} className="card" style={{ padding: 14 }}>
            <div className="toolbar">
              <span className="chip chip-accent">{r.channelID}</span>
              <span className={`chip ${REPLY_CLS[r.status] ?? "chip-neutral"}`}>{REPLY_LABEL[r.status] ?? r.status}</span>
              {r.author && <strong style={{ fontSize: 13 }}>{r.author}</strong>}
              {r.url && <a href={r.url} target="_blank" rel="noreferrer" className="mono">ver</a>}
              <span className="spacer" />
              <button className="btn btn-sm" disabled={busyID === r.id} onClick={() => { setBusyID(r.id); void mark(r.id, "suggested").finally(() => setBusyID(null)) }}>
                {busyID === r.id ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />} Sugerir respuesta
              </button>
            </div>
            <p style={{ margin: "8px 0 0", whiteSpace: "pre-wrap" }}>{r.text}</p>
            {r.suggestedReply && (
              <div className="card" style={{ marginTop: 10, padding: "10px 12px", background: "var(--surface-2)", boxShadow: "none" }}>
                <span className="micro">Respuesta sugerida</span>
                <p style={{ margin: "4px 0 0", whiteSpace: "pre-wrap" }}>{r.suggestedReply}</p>
              </div>
            )}
          </article>
        ))}
      </div>

      <article className="card" style={{ padding: 16 }}>
        <h3 className="section-title" style={{ marginBottom: 10 }}>Registrar un comentario a mano</h3>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="toolbar">
            <input className="input" style={{ flex: 1 }} placeholder="Canal (ej. product-hunt)" aria-label="Canal del comentario" value={form.channelID} onChange={(e) => setForm({ ...form, channelID: e.target.value })} />
            <input className="input" style={{ flex: 1 }} placeholder="Autor (opcional)" aria-label="Autor del comentario" value={form.author} onChange={(e) => setForm({ ...form, author: e.target.value })} />
          </div>
          <textarea className="textarea" rows={3} placeholder="Texto del comentario…" aria-label="Texto del comentario" value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} />
          <div>
            <button className="btn btn-primary" disabled={!form.text.trim() || !form.channelID.trim()} onClick={() => void medfex.promotion.addReply(campaign.id, form).then(() => { setForm({ ...form, text: "", author: "" }); void load() })}>
              <Inbox size={14} /> Añadir a la bandeja
            </button>
          </div>
        </div>
      </article>
    </div>
  )
}

export function CalendarTab({ campaign }: { campaign: Campaign }) {
  const [jobs, setJobs] = useState<ScheduledJob[]>([])
  const [queue, setQueue] = useState({ channelID: campaign.channelIDs[0] ?? "", inDays: "28" })

  const load = useCallback(async () => {
    try {
      const list = await medfex.promotion.schedules(campaign.id)
      moreTabsLog.debug(`calendario en campaña ${campaign.id}: ${list.length} tareas`)
      setJobs(list)
    } catch (e) { moreTabsLog.debug("calendario no disponible", errorMessage(e)) }
  }, [campaign.id])
  useEffect(() => { void load() }, [load])

  const fmt = (ts: number) => new Date(ts).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })

  return (
    <div className="pad" style={{ maxWidth: 900, display: "flex", flexDirection: "column", gap: 14 }}>
      <div>
        <h2 className="section-title">Calendario de la campaña</h2>
        <p className="muted" style={{ margin: 0 }}>Colas, revisión semanal y reposts programados.</p>
      </div>

      <div className="toolbar card" style={{ padding: 14 }}>
        <CalendarClock size={16} style={{ color: "var(--accent)" }} />
        <input className="input" style={{ width: 200, maxWidth: "100%" }} placeholder="Canal con cola (ej. tinylaunch)" aria-label="Canal con cola" value={queue.channelID} onChange={(e) => setQueue({ ...queue, channelID: e.target.value })} />
        <input className="input" style={{ width: 90 }} placeholder="En días" aria-label="Días hasta la cola" inputMode="numeric" value={queue.inDays} onChange={(e) => setQueue({ ...queue, inDays: e.target.value })} />
        <button className="btn btn-sm btn-primary" disabled={!queue.channelID.trim()} onClick={() => void medfex.promotion.bookQueue(campaign.id, queue.channelID.trim(), Number(queue.inDays) || 0).then(() => void load())}>
          Reservar cola
        </button>
        <span className="spacer" />
        <button className="btn btn-sm" onClick={() => void medfex.promotion.scheduleJob(campaign.id, { kind: "weekly_review", inDays: 7, recurDays: 7 }).then(() => void load())}>
          Activar revisión semanal
        </button>
      </div>

      {jobs.length === 0 && <EmptyState title="Sin tareas programadas." />}
      <div style={{ display: "flex", flexDirection: "column" }}>
        {jobs.map((j) => (
          <div key={j.id} className="row-item" style={{ borderBottom: "1px solid var(--border)", borderRadius: 0 }}>
            <CalendarClock size={15} style={{ color: "var(--text-2)" }} />
            <span className="chip chip-neutral">{j.kind}</span>
            {j.channelID && <span className="chip chip-accent">{j.channelID}</span>}
            <span style={{ flex: 1 }}>{fmt(j.runAt)}{j.recurDays ? <span className="muted"> · cada {j.recurDays} días</span> : null}{j.text ? <span className="muted"> · {j.text}</span> : null}</span>
            <span className={`chip ${j.status === "done" ? "chip-ok" : j.status === "failed" ? "chip-err" : j.status === "cancelled" ? "chip-neutral" : "chip-info"}`}>{JOB_LABEL[j.status] ?? j.status}</span>
            {j.status === "pending" && (
              <button className="btn btn-ghost btn-sm btn-icon" title="Cancelar" aria-label="Cancelar tarea" onClick={() => void medfex.promotion.cancelSchedule(j.id).then(() => void load())}>
                <Trash2 size={14} />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
