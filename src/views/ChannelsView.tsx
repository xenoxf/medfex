import { useCallback, useEffect, useMemo, useState } from "react"
import { ExternalLink, HeartPulse, Loader2, Sparkles } from "lucide-react"
import { Banner, EmptyState, SearchField } from "../components/primitives"
import { useI18n, type Dict } from "../i18n"
import { medfex } from "../services"
import { createLogger, errorMessage } from "../services/logger"
import type { PromotionChannel } from "../types/promotion"

const KINDS = ["all", "launch", "community", "directory", "social", "marketplace"] as const
const RISK_CLS: Record<string, string> = { low: "chip-ok", medium: "chip-warn", high: "chip-err" }

function kindText(t: Dict): Record<string, string> {
  return { all: t.kindAll, launch: t.kindLaunch, community: t.kindCommunity, directory: t.kindDirectory, social: t.kindSocial, marketplace: t.kindMarketplace }
}
function riskText(t: Dict): Record<string, string> {
  return { low: t.riskLow, medium: t.riskMedium, high: t.riskHigh }
}
function autoText(t: Dict): Record<string, string> {
  return { api: t.autoApi, browser: t.autoBrowser, computer_use: t.autoComputerUse, manual: t.autoManual }
}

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
  const { t } = useI18n()
  const KIND_LABEL = kindText(t)
  const RISK_LABEL = riskText(t)
  const AUTO_LABEL = autoText(t)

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
      setError(e instanceof Error ? e.message : t.loadChannelsError)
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
      <h1 className="board-title">{t.channelsTitle}</h1>

      <div className="board-head" style={{ flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 280px", maxWidth: 460 }}>
          <SearchField value={query} onChange={setQuery} placeholder={t.searchChannelsPlaceholder} label={t.searchChannelsLabel} clearLabel={t.clearSearch} />
        </div>
        <div className="toolbar" role="group" aria-label={t.filterByKind}>
          {KINDS.map((k) => (
            <button key={k} className={`btn btn-sm${kind === k ? " btn-primary" : ""}`} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {KIND_LABEL[k]}
            </button>
          ))}
        </div>
        <span className="spacer" />
        <button className="btn" onClick={() => void refreshHealth()} disabled={checking}>
          {checking ? <Loader2 size={14} className="spin" /> : <HeartPulse size={14} />} {t.checkRulesLive}
        </button>
      </div>

      <div style={{ padding: "16px var(--gutter) 32px" }}>
        {error && <div style={{ marginBottom: 16 }}><Banner tone="err">{error}</Banner></div>}
        {loading ? (
          <div className="grid-cards" aria-label={t.loadingChannels}>
            {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="skeleton" style={{ minHeight: 148 }} />)}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            title={t.emptyChannelsTitle}
            action={
              <button className="btn" onClick={() => { setQuery(""); setKind("all") }}>
                {t.clearSearchFilter}
              </button>
            }
          >
            <p>{t.emptyChannelsDesc}</p>
          </EmptyState>
        ) : (
          <div className="grid-cards">
            {filtered.map((c) => {
              const h = health.get(c.id)
              return (
                <article key={c.id} className="card" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 8 }}>
                  <div className="toolbar">
                    <strong style={{ fontSize: 15 }}>{c.name}</strong>
                    {recommendedIds.has(c.id) && <span className="chip chip-accent"><Sparkles size={11} /> {t.recommended}</span>}
                    <span className="spacer" />
                    {h && <span className={`status-dot${h.ok ? " ok" : " bad"}`} title={h.ok ? t.healthOkTitle : t.healthBadTitle} />}
                    <span className={`chip ${RISK_CLS[c.riskLevel]}`}>{RISK_LABEL[c.riskLevel] ?? c.riskLevel}</span>
                  </div>
                  <div className="muted" style={{ fontSize: 12.5 }}>
                    {KIND_LABEL[c.kind] ?? c.kind} · {AUTO_LABEL[c.automation] ?? c.automation} · {c.needsAccount ? t.requiresAccount : t.noAccountNeeded}{" "}
                    <a href={c.url} target="_blank" rel="noreferrer" className="mono" style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                      {c.url.replace(/^https?:\/\//, "")} <ExternalLink size={11} />
                    </a>
                  </div>
                  <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>{c.notes}</p>
                  <div className="muted" style={{ fontSize: 12.5 }}>{c.bestFor.join(" · ")}</div>
                  {c.rulesUrl && (
                    <a href={c.rulesUrl} target="_blank" rel="noreferrer" style={{ fontSize: 12.5 }}>{t.rulesOfSite} <ExternalLink size={11} style={{ verticalAlign: -1 }} /></a>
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
