import { useCallback, useEffect, useState, type ReactNode } from "react"
import { Bell, CheckCircle2, LibraryBig, Loader2, Play, Plus, RefreshCw, Stethoscope, TriangleAlert, XCircle } from "lucide-react"
import { medfex } from "../services"
import { createLogger, errorMessage } from "../services/logger"
import { useAppStore } from "../store"
import type { AppNotification, CopyWinner } from "../types/promotion"

interface DoctorCheck { id: string; label: string; status: string; detail: string; fix?: string }
interface DoctorReport { ok: boolean; checks: DoctorCheck[]; generatedAt: number }

const STATUS_ICON: Record<string, ReactNode> = {
  ok: <CheckCircle2 size={15} style={{ color: "var(--ok)" }} />,
  warn: <TriangleAlert size={15} style={{ color: "var(--warn)" }} />,
  error: <XCircle size={15} style={{ color: "var(--err)" }} />,
}

const systemLog = createLogger("system")

export default function SystemView() {
  const refreshUnread = useAppStore((s) => s.refreshUnread)
  const [doctor, setDoctor] = useState<DoctorReport | null>(null)
  const [doctorBusy, setDoctorBusy] = useState(false)
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const [copies, setCopies] = useState<CopyWinner[]>([])
  const [copyForm, setCopyForm] = useState({ channelID: "", title: "", body: "", performance: "" })
  const [overview, setOverview] = useState<any>(null)

  const loadNotifs = useCallback(async () => {
    try {
      const list = await medfex.promotion.notifications()
      systemLog.debug(`notificaciones cargadas: ${list.length}`)
      setNotifications(list)
    } catch (e) { systemLog.debug("notificaciones no disponibles todavía", errorMessage(e)) }
    void refreshUnread()
  }, [refreshUnread])

  const runDoctor = useCallback(async () => {
    systemLog.info("ejecutando doctor del entorno")
    setDoctorBusy(true)
    try {
      const report = await medfex.promotion.doctor()
      systemLog.info(`doctor terminado ok=${report.ok} checks=${report.checks.length} (${report.checks.filter((c) => c.status === "ok").length} ok, ${report.checks.filter((c) => c.status === "warn").length} warn, ${report.checks.filter((c) => c.status === "error").length} error)`)
      setDoctor(report)
    } catch (e) { systemLog.warn("el doctor no pudo completarse", errorMessage(e)) } finally { setDoctorBusy(false) }
  }, [])

  const loadLibrary = useCallback(async () => {
    try {
      const list = await medfex.promotion.copyLibrary()
      systemLog.debug(`biblioteca de copies cargada: ${list.length}`)
      setCopies(list)
    } catch (e) { systemLog.debug("biblioteca de copies no disponible", errorMessage(e)) }
    try { setOverview(await medfex.promotion.library()) } catch (e) { systemLog.debug("resumen de biblioteca no disponible", errorMessage(e)) }
  }, [])

  useEffect(() => { void loadNotifs(); void runDoctor(); void loadLibrary() }, [loadNotifs, runDoctor, loadLibrary])

  return (
    <div className="central-scroll">
      <div className="board-title">Sistema</div>
      <p className="board-sub">Salud del entorno, parte diario de la autonomía y lo que la app ha aprendido entre campañas.</p>

      <div style={{ padding: "18px 28px 32px", maxWidth: 980, display: "flex", flexDirection: "column", gap: 16 }}>
        {/* Doctor */}
        <section className="card" style={{ padding: 18 }}>
          <div className="toolbar">
            <Stethoscope size={16} style={{ color: "var(--accent)" }} />
            <h2 className="section-title" style={{ margin: 0 }}>Doctor del entorno</h2>
            <span className="spacer" />
            <button className="btn btn-sm" onClick={() => void runDoctor()} disabled={doctorBusy}>
              {doctorBusy ? <Loader2 size={13} className="spin" /> : <Play size={13} />} Ejecutar de nuevo
            </button>
          </div>
          {!doctor ? (
            <p className="muted" style={{ marginBottom: 0 }}><Loader2 size={14} className="spin" /> Comprobando…</p>
          ) : (
            <div style={{ marginTop: 10, display: "flex", flexDirection: "column" }}>
              {doctor.checks.map((c) => (
                <div key={c.id} className="row-item" style={{ borderBottom: "1px solid var(--border)", borderRadius: 0, alignItems: "flex-start" }}>
                  {STATUS_ICON[c.status] ?? STATUS_ICON.warn}
                  <div style={{ flex: 1 }}>
                    <strong style={{ fontSize: 13.5 }}>{c.label}</strong>
                    <div className="muted" style={{ fontSize: 12.5 }}>{c.detail}{c.fix && <span> · <span style={{ color: "var(--warn)" }}>{c.fix}</span></span>}</div>
                  </div>
                  <span className={`chip ${c.status === "ok" ? "chip-ok" : c.status === "error" ? "chip-err" : "chip-warn"}`}>{c.status}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Notificaciones */}
        <section className="card" style={{ padding: 18 }}>
          <div className="toolbar">
            <Bell size={16} style={{ color: "var(--accent)" }} />
            <h2 className="section-title" style={{ margin: 0 }}>Notificaciones</h2>
            <span className="spacer" />
            <button className="btn btn-sm btn-ghost" onClick={() => void medfex.promotion.notifications(undefined, false).then(setNotifications)}>
              <RefreshCw size={13} /> Actualizar
            </button>
            <button className="btn btn-sm" onClick={() => void medfex.promotion.markAllNotificationsRead().then(() => void loadNotifs())}>Marcar leídas</button>
          </div>
          <div style={{ marginTop: 8, display: "flex", flexDirection: "column" }}>
            {notifications.length === 0 && <p className="muted" style={{ margin: "8px 0 0" }}>Sin notificaciones. Aquí llegará el parte diario: publicaciones, bloqueos y tareas programadas ejecutadas.</p>}
            {notifications.slice(0, 20).map((n) => (
              <div key={n.id} className="row-item" style={{ borderBottom: "1px solid var(--border)", borderRadius: 0, opacity: n.read ? 0.65 : 1 }}>
                <span className={`chip ${n.kind === "blocked" ? "chip-err" : n.kind === "published" ? "chip-ok" : "chip-info"}`}>{n.kind}</span>
                <div style={{ flex: 1 }}>
                  <strong style={{ fontSize: 13.5 }}>{n.title}</strong>
                  <div className="muted" style={{ fontSize: 12.5 }}>{n.body} · {new Date(n.createdAt).toLocaleString()}</div>
                </div>
                {!n.read && (
                  <button className="btn btn-sm" onClick={() => void medfex.promotion.markNotificationRead(n.id).then(() => void loadNotifs())}>Leído</button>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Biblioteca */}
        <section className="card" style={{ padding: 18 }}>
          <div className="toolbar">
            <LibraryBig size={16} style={{ color: "var(--accent)" }} />
            <h2 className="section-title" style={{ margin: 0 }}>Biblioteca entre campañas</h2>
            <span className="spacer" />
            <button className="btn btn-sm btn-ghost" onClick={() => void loadLibrary()}><RefreshCw size={13} /> Actualizar</button>
          </div>
          {overview && (
            <p className="muted" style={{ fontSize: 13 }}>
              {overview.campaigns?.length ?? 0} campañas · {Object.keys(overview.accountsByUsername ?? {}).length} cuentas del producto conocidas · {(overview.metrics ?? []).length} métricas registradas
            </p>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
            {copies.length === 0 && <p className="muted" style={{ margin: 0 }}>Sin copy ganadora guardada. Cuando un texto rinda, guárdalo aquí como base (no para copy-pegar).</p>}
            {copies.map((w) => (
              <div key={w.id} className="card" style={{ padding: "10px 14px", background: "var(--surface-2)", boxShadow: "none" }}>
                <span className="chip chip-accent">{w.channelID}</span> <strong>{w.title}</strong>
                {w.performance && <span className="chip chip-ok" style={{ marginLeft: 6 }}>{w.performance}</span>}
                <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>{w.body.slice(0, 220)}{w.body.length > 220 ? "…" : ""}</div>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 14 }}>
            <span className="micro">Guardar una ganadora</span>
            <div className="toolbar">
              <input className="input" style={{ flex: 1 }} placeholder="Canal" value={copyForm.channelID} onChange={(e) => setCopyForm({ ...copyForm, channelID: e.target.value })} />
              <input className="input" style={{ flex: 2 }} placeholder="Título que funcionó" value={copyForm.title} onChange={(e) => setCopyForm({ ...copyForm, title: e.target.value })} />
              <input className="input" style={{ flex: 1 }} placeholder="Rendimiento (ej. top 3 PH)" value={copyForm.performance} onChange={(e) => setCopyForm({ ...copyForm, performance: e.target.value })} />
            </div>
            <textarea className="textarea" rows={3} placeholder="Cuerpo que funcionó…" value={copyForm.body} onChange={(e) => setCopyForm({ ...copyForm, body: e.target.value })} />
            <div>
              <button className="btn btn-primary btn-sm" disabled={!copyForm.title.trim() || !copyForm.body.trim() || !copyForm.channelID.trim()}
                onClick={() => void medfex.promotion.saveCopyWinner(copyForm).then(() => { setCopyForm({ channelID: "", title: "", body: "", performance: "" }); void loadLibrary() })}>
                <Plus size={13} /> Guardar en la biblioteca
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
