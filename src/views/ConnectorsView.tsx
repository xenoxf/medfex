import { useEffect, useState } from "react"
import { ArrowRight, ExternalLink, Loader2, MonitorSmartphone, Plug } from "lucide-react"
import { medfex } from "../services"
import { createLogger, errorMessage } from "../services/logger"
import type { ConnectorPlatform, HostingPlatformId } from "../types/promotion"

const connectorsLog = createLogger("connectors")

export default function ConnectorsView() {
  const [platforms, setPlatforms] = useState<ConnectorPlatform[]>([])
  const [reliable, setReliable] = useState(true)
  const [paths, setPaths] = useState<Record<string, string[]>>({})
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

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
        setError(e instanceof Error ? e.message : "No se pudieron cargar los conectores")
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
      setNotice(`«${intent.buttonLabel}» — se abrió ${p.name} para que inicies sesión y apruebes el acceso. Después, el agente ya puede desplegar/publicar en esa cuenta. (${intent.instructions})`)
    } catch (e) {
      connectorsLog.error(`no se pudo crear el intent de conexión con ${p.id}`, errorMessage(e))
      setNotice(e instanceof Error ? e.message : "No se pudo crear el intent de conexión")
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
      <div className="board-title">Conectores</div>
      <p className="board-sub">Plataformas completas con MCP oficial. Conecta una vez con tu cuenta (estilo ChatGPT) y el agente opera ahí dentro; si tu modelo domina Computer Use, esa vía va primero igualmente.</p>

      <div style={{ padding: "18px 28px 32px", maxWidth: 980, display: "flex", flexDirection: "column", gap: 16 }}>
        {error && <div className="empty-note">{error}</div>}
        {notice && <div className="card" style={{ padding: "12px 16px", background: "var(--accent-soft)", borderColor: "var(--border-strong)", fontSize: 13 }}>{notice}</div>}

        <div className="card" style={{ padding: 14 }}>
          <div className="toolbar">
            <MonitorSmartphone size={16} style={{ color: "var(--accent)" }} />
            <strong>Orden de vías</strong>
            <span className="muted">Si Computer Use le va bien a tu modelo, va primero; si no, manda el MCP conectado.</span>
            <span className="spacer" />
            <label className="toolbar" style={{ gap: 7, fontSize: 13, cursor: "pointer" }}>
              <input type="checkbox" checked={reliable} onChange={(e) => void toggleReliable(e.target.checked)} style={{ accentColor: "var(--accent)", width: 15, height: 15 }} />
              Computer Use fiable
            </label>
          </div>
          {platforms.map((p) => (
            <div key={p.id} className="toolbar" style={{ marginTop: 8, gap: 6 }}>
              <span style={{ width: 74, fontWeight: 600 }}>{p.name}</span>
              {(paths[p.id] ?? []).map((path, i) => (
                <span key={path} className="toolbar" style={{ gap: 6 }}>
                  {i > 0 && <ArrowRight size={12} style={{ color: "var(--text-3)" }} />}
                  <span className={`chip ${i === 0 ? "chip-accent" : "chip-neutral"}`}>{path}</span>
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
                <span className="chip chip-info">{p.authType}</span>
                <span className="spacer" />
                <Plug size={15} style={{ color: "var(--text-3)" }} />
              </div>
              <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>{p.notes}</p>
              <div className="mono muted" style={{ wordBreak: "break-all" }}>{p.mcpUrl}</div>
              <div className="toolbar" style={{ marginTop: "auto" }}>
                <button className="btn btn-primary" disabled={busy === p.id} onClick={() => void connect(p)}>
                  {busy === p.id ? <Loader2 size={14} className="spin" /> : <ExternalLink size={14} />} Conectar con {p.name}
                </button>
                <a className="btn btn-sm" href={p.docsUrl} target="_blank" rel="noreferrer">Docs</a>
              </div>
            </article>
          ))}
          {platforms.length === 0 && !error && <div className="muted"><Loader2 size={15} className="spin" /> Cargando conectores…</div>}
        </div>
      </div>
    </div>
  )
}
