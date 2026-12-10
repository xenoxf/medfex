import { useEffect, useState } from "react"
import { ArrowRight, ExternalLink, Loader2, MonitorSmartphone, Plug } from "lucide-react"
import { Banner } from "../components/primitives"
import { useI18n, type Dict } from "../i18n"
import { medfex } from "../services"
import { createLogger, errorMessage } from "../services/logger"
import type { ConnectorPlatform, HostingPlatformId } from "../types/promotion"

const connectorsLog = createLogger("connectors")
function pathText(t: Dict): Record<string, string> {
  return { computer_use: t.pathComputerUse, mcp: t.pathMcp, user_session: t.pathUserSession }
}
const AUTH_LABEL: Record<string, string> = { oauth: "OAuth" }

export default function ConnectorsView() {
  const [platforms, setPlatforms] = useState<ConnectorPlatform[]>([])
  const [reliable, setReliable] = useState(true)
  const [paths, setPaths] = useState<Record<string, string[]>>({})
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { t } = useI18n()
  const PATH_LABEL = pathText(t)

  useEffect(() => {
    connectorsLog.debug("cargando conectores y sus vías de acceso")
    medfex.promotion.connectors()
      .then(async (list) => {
        connectorsLog.info(`conectores cargados: ${list.map((p) => p.id).join(", ") || "ninguno"}`)
        setPlatforms(list)
        const entries = await Promise.all(list.map(async (p) => [p.id, (await medfex.promotion.accessPaths(p.id, true).catch(() => ({ paths: [] as string[] }))).paths] as const))
        setPaths(Object.fromEntries(entries))
      })
      .catch((e) => {
        connectorsLog.error("no se pudieron cargar los conectores", errorMessage(e))
        setError(e instanceof Error ? e.message : t.loadConnectorsError)
      })
  }, [])

  async function connect(p: ConnectorPlatform) {
    connectorsLog.info(`crear intent de conexión con ${p.id}`)
    setBusy(p.id)
    setNotice(null)
    try {
      const intent = await medfex.promotion.connectIntent(p.id as HostingPlatformId)
      connectorsLog.info(`intent de ${p.id} creado: abriendo ${intent.authUrl}`)
      window.open(intent.authUrl, "_blank", "noopener")
      setNotice(t.connectNotice.replace("{button}", intent.buttonLabel).replace("{name}", p.name).replace("{instructions}", intent.instructions))
    } catch (e) {
      connectorsLog.error(`no se pudo crear el intent de conexión con ${p.id}`, errorMessage(e))
      setNotice(e instanceof Error ? e.message : t.connectIntentError)
    } finally {
      setBusy(null)
    }
  }

  async function toggleReliable(next: boolean) {
    connectorsLog.info(`computerUseReliable=${next}: recalculando vías de acceso`)
    setReliable(next)
    const entries = await Promise.all(platforms.map(async (p) => [p.id, (await medfex.promotion.accessPaths(p.id, next).catch(() => ({ paths: [] as string[] }))).paths] as const))
    setPaths(Object.fromEntries(entries))
  }

  return (
    <div className="central-scroll">
      <h1 className="board-title">{t.connectorsTitle}</h1>
      <p className="board-sub">{t.connectorsSubtitle}</p>

      <div style={{ padding: "18px var(--gutter) 32px", maxWidth: 980, display: "flex", flexDirection: "column", gap: 16 }}>
        {error && <Banner tone="err">{error}</Banner>}
        {notice && <Banner tone="info">{notice}</Banner>}

        <div className="card" style={{ padding: 14 }}>
          <div className="toolbar">
            <MonitorSmartphone size={16} style={{ color: "var(--accent)" }} />
            <strong>{t.accessOrderTitle}</strong>
            <span className="spacer" />
            <label className="toolbar" style={{ gap: 7, fontSize: 13, cursor: "pointer" }}>
              <input type="checkbox" checked={reliable} onChange={(e) => void toggleReliable(e.target.checked)} style={{ accentColor: "var(--accent)", width: 15, height: 15 }} />
              {t.reliableComputerUse}
            </label>
          </div>
          {platforms.map((p) => (
            <div key={p.id} className="toolbar" style={{ marginTop: 8, gap: 6 }}>
              <span style={{ width: 74, fontWeight: 600 }}>{p.name}</span>
              {(paths[p.id] ?? []).map((path, i) => (
                <span key={path} className="toolbar" style={{ gap: 6 }}>
                  {i > 0 && <ArrowRight size={12} style={{ color: "var(--text-3)" }} />}
                  <span className={`chip ${i === 0 ? "chip-accent" : "chip-neutral"}`}>{PATH_LABEL[path] ?? path}</span>
                </span>
              ))}
            </div>
          ))}
        </div>

        <div className="grid-cards">
          {platforms.map((p) => (
            <article key={p.id} className="card" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="toolbar">
                <strong style={{ fontSize: 16 }}>{p.name}</strong>
                <span className="chip chip-info">{AUTH_LABEL[p.authType] ?? p.authType}</span>
                <span className="spacer" />
                <Plug size={15} style={{ color: "var(--text-3)" }} />
              </div>
              <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>{p.notes}</p>
              <div className="mono muted" style={{ wordBreak: "break-all" }}>{p.mcpUrl}</div>
              <div className="toolbar" style={{ marginTop: "auto" }}>
                <button className="btn btn-primary" disabled={busy === p.id} onClick={() => void connect(p)}>
                  {busy === p.id ? <Loader2 size={14} className="spin" /> : <ExternalLink size={14} />} {t.connectWith} {p.name}
                </button>
                <a className="btn btn-sm" href={p.docsUrl} target="_blank" rel="noreferrer">{t.docsButton}</a>
              </div>
            </article>
          ))}
          {platforms.length === 0 && !error && <div className="muted"><Loader2 size={15} className="spin" /> {t.loadingConnectors}</div>}
        </div>
      </div>
    </div>
  )
}
