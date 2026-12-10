import { useCallback, useEffect, useMemo, useState } from "react"
import { ExternalLink, HeartPulse, Loader2, Search, Sparkles } from "lucide-react"
import { medfex } from "../services"
import { createLogger, errorMessage } from "../services/logger"
import type { PromotionChannel } from "../types/promotion"

const KINDS = ["all", "launch", "community", "directory", "social", "marketplace"] as const
const RISK_CLS: Record<string, string> = { low: "chip-ok", medium: "chip-warn", high: "chip-err" }
const AUTO_LABEL: Record<string, string> = { api: "API/MCP", browser: "Navegador", computer_use: "Computer Use", manual: "Manual" }

const channelsLog = createLogger("channels")

export default function ChannelsView() {
  const [channels, setChannels] = useState<PromotionChannel[]>([])
  const [recommendedIds, setRecommendedIds] = useState<Set<string>>(new Set())
  const [health, setHealth] = useState<Map<string, { ok: boolean; stale: boolean }>>(new Map())
  const [query, setQuery] = useState("")
  const [kind, setKind] = useState<(typeof KINDS)[number]>("all")
  const [loading, setLoading] = useState(true)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    channelsLog.debug("cargando catálogo de canales y recomendados")
    setLoading(true)
    try {
      const [all, recs] = await Promise.all([
        medfex.promotion.listChannels(),
        medfex.promotion.recommendedChannels({ prompt: "app startup herramienta para usuarios" }).catch(() => [] as PromotionChannel[]),
      ])
      channelsLog.info(`catálogo cargado: ${all.length} canales, ${recs.length} recomendados`)
      setChannels(all)
      setRecommendedIds(new Set(recs.map((r) => r.id)))
      setError(null)
    } catch (e) {
      channelsLog.error("no se pudo cargar el catálogo de canales", errorMessage(e))
      setError(e instanceof Error ? e.message : "No se pudieron cargar los canales")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  async function refreshHealth() {
    channelsLog.info("comprobando reglas/salud de canales en vivo")
    setChecking(true)
    try {
      const rows = await medfex.promotion.channelsHealth(true)
      channelsLog.info(`salud de canales: ${rows.filter((r) => r.ok).length}/${rows.length} OK`)
      setHealth(new Map(rows.map((r) => [r.channelID, { ok: r.ok, stale: r.stale }])))
    } catch (e) {
      channelsLog.warn("falló la comprobación de salud de canales", errorMessage(e))
    } finally { setChecking(false) }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return channels.filter((c) =>
      (kind === "all" || c.kind === kind) &&
      (!q || [c.name, c.notes, c.bestFor.join(" ")].some((v) => v.toLowerCase().includes(q))),
    )
  }, [channels, query, kind])

  return (
    <div className="central-scroll">
      <div className="board-title">Canales de promoción</div>
      <p className="board-sub">Launch pads, comunidades y directorios donde el agente puede publicar tu producto — con su riesgo anti-spam y vía de publicación.</p>

      <div className="board-head" style={{ flexWrap: "wrap" }}>
        <div style={{ position: "relative", flex: "1 1 280px", maxWidth: 460 }}>
          <Search size={15} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--text-3)" }} />
          <input className="input" style={{ paddingLeft: 32 }} placeholder="Buscar por nombre, audiencia o keyword…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="toolbar">
          {KINDS.map((k) => (
            <button key={k} className={`chip ${kind === k ? "chip-accent" : "chip-neutral"}`} style={{ height: 28, border: 0, cursor: "pointer" }} onClick={() => setKind(k)}>
              {k === "all" ? "Todos" : k}
            </button>
          ))}
        </div>
        <span className="spacer" />
        <button className="btn" onClick={() => void refreshHealth()} disabled={checking}>
          {checking ? <Loader2 size={14} className="spin" /> : <HeartPulse size={14} />} Comprobar reglas en vivo
        </button>
      </div>

      <div style={{ padding: "16px 28px 32px" }}>
        {error && <div className="empty-note" style={{ marginBottom: 16 }}>{error}</div>}
        {loading ? (
          <div className="muted"><Loader2 size={15} className="spin" /> Cargando catálogo…</div>
        ) : filtered.length === 0 ? (
          <div className="empty-note">Ningún canal coincide con el filtro.</div>
        ) : (
          <div className="grid-cards">
            {filtered.map((c) => {
              const h = health.get(c.id)
              return (
                <article key={c.id} className="card" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 8 }}>
                  <div className="toolbar">
                    <strong style={{ fontSize: 15 }}>{c.name}</strong>
                    {recommendedIds.has(c.id) && <span className="chip chip-accent"><Sparkles size={11} /> Recomendado</span>}
                    <span className="spacer" />
                    {h && <span className={`status-dot${h.ok ? " ok" : " bad"}`} title={h.ok ? "URL/reglas OK" : "Sin respuesta"} />}
                    <span className={`chip ${RISK_CLS[c.riskLevel]}`}>{c.riskLevel}</span>
                  </div>
                  <div className="toolbar" style={{ gap: 6 }}>
                    <span className="chip chip-neutral">{c.kind}</span>
                    <span className="chip chip-info">{AUTO_LABEL[c.automation] ?? c.automation}</span>
                    <span className="chip chip-neutral">{c.needsAccount ? "Requiere cuenta" : "Sin cuenta previa"}</span>
                    <a href={c.url} target="_blank" rel="noreferrer" className="mono" style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                      {c.url.replace(/^https?:\/\//, "")} <ExternalLink size={11} />
                    </a>
                  </div>
                  <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>{c.notes}</p>
                  <div className="toolbar" style={{ gap: 5 }}>
                    {c.bestFor.map((b) => <span key={b} className="chip chip-neutral">{b}</span>)}
                  </div>
                  {c.rulesUrl && (
                    <a href={c.rulesUrl} target="_blank" rel="noreferrer" style={{ fontSize: 12.5 }}>Reglas del sitio <ExternalLink size={11} style={{ verticalAlign: -1 }} /></a>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
