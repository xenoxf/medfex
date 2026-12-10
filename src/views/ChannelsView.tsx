import { useCallback, useEffect, useMemo, useState } from "react"
import { ExternalLink, HeartPulse, Loader2, Sparkles } from "lucide-react"
import { Banner, EmptyState, SearchField } from "../components/primitives"
import { medfex } from "../services"
import { createLogger, errorMessage } from "../services/logger"
import type { PromotionChannel } from "../types/promotion"

const KINDS = ["all", "launch", "community", "directory", "social", "marketplace"] as const
const KIND_LABEL: Record<string, string> = { all: "Todos", launch: "Lanzamiento", community: "Comunidad", directory: "Directorio", social: "Social", marketplace: "Marketplace" }
const RISK_CLS: Record<string, string> = { low: "chip-ok", medium: "chip-warn", high: "chip-err" }
const RISK_LABEL: Record<string, string> = { low: "Riesgo bajo", medium: "Riesgo medio", high: "Riesgo alto" }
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
      <h1 className="board-title">Canales de promoción</h1>

      <div className="board-head" style={{ flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 280px", maxWidth: 460 }}>
          <SearchField value={query} onChange={setQuery} placeholder="Buscar por nombre, audiencia o keyword…" label="Buscar canales" />
        </div>
        <div className="toolbar" role="group" aria-label="Filtrar por tipo de canal">
          {KINDS.map((k) => (
            <button key={k} className={`btn btn-sm${kind === k ? " btn-primary" : ""}`} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {KIND_LABEL[k]}
            </button>
          ))}
        </div>
        <span className="spacer" />
        <button className="btn" onClick={() => void refreshHealth()} disabled={checking}>
          {checking ? <Loader2 size={14} className="spin" /> : <HeartPulse size={14} />} Comprobar reglas en vivo
        </button>
      </div>

      <div style={{ padding: "16px var(--gutter) 32px" }}>
        {error && <div style={{ marginBottom: 16 }}><Banner tone="err">{error}</Banner></div>}
        {loading ? (
          <div className="grid-cards" aria-label="Cargando catálogo de canales">
            {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="skeleton" style={{ minHeight: 148 }} />)}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            title="Ningún canal coincide"
            action={
              <button className="btn" onClick={() => { setQuery(""); setKind("all") }}>
                Limpiar búsqueda y filtro
              </button>
            }
          >
            <p>Prueba con otra búsqueda o cambia el filtro de tipo.</p>
          </EmptyState>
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
                    <span className={`chip ${RISK_CLS[c.riskLevel]}`}>{RISK_LABEL[c.riskLevel] ?? c.riskLevel}</span>
                  </div>
                  <div className="muted" style={{ fontSize: 12.5 }}>
                    {KIND_LABEL[c.kind] ?? c.kind} · {AUTO_LABEL[c.automation] ?? c.automation} · {c.needsAccount ? "Requiere cuenta" : "Sin cuenta previa"}{" "}
                    <a href={c.url} target="_blank" rel="noreferrer" className="mono" style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                      {c.url.replace(/^https?:\/\//, "")} <ExternalLink size={11} />
                    </a>
                  </div>
                  <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>{c.notes}</p>
                  <div className="muted" style={{ fontSize: 12.5 }}>{c.bestFor.join(" · ")}</div>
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
