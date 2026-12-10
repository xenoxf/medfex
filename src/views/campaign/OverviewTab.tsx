import { useCallback, useEffect, useState } from "react"
import { Globe, KeyRound, Loader2, Rocket } from "lucide-react"
import { medfex } from "../../services"
import { createLogger, errorMessage } from "../../services/logger"
import { useAppStore } from "../../store"
import type { Campaign, CampaignBudget, HostingPlatformId, LandingSite } from "../../types/promotion"

interface AccountRow { channelID: string; username: string; email?: string; profileUrl?: string; passwordSet: boolean; createdAt: number }

const overviewLog = createLogger("overview")

export default function OverviewTab({ campaign }: { campaign: Campaign }) {
  const setView = useAppStore((s) => s.setView)
  const [accounts, setAccounts] = useState<AccountRow[]>([])
  const [budget, setBudget] = useState<CampaignBudget | null>(null)
  const [capInput, setCapInput] = useState("")
  const [landings, setLandings] = useState<LandingSite[]>([])
  const [deploying, setDeploying] = useState<HostingPlatformId | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    try { const list = await medfex.promotion.accounts(campaign.id); overviewLog.debug(`cuentas del producto en campaña ${campaign.id}: ${list.length}`); setAccounts(list) } catch (e) { overviewLog.debug("cuentas del producto no disponibles", errorMessage(e)) }
    try { setBudget(await medfex.promotion.budget(campaign.id)) } catch (e) { overviewLog.debug("presupuesto no disponible", errorMessage(e)) }
    try { setLandings(await medfex.promotion.landingList(campaign.id)) } catch (e) { overviewLog.debug("landings no disponibles", errorMessage(e)) }
  }, [campaign.id])

  useEffect(() => { void load() }, [load])

  async function deploy(platform: HostingPlatformId) {
    overviewLog.info(`encargando despliegue de landing en ${platform} (campaña ${campaign.id})`)
    setDeploying(platform)
    setNotice(null)
    try {
      const res = await medfex.promotion.deployLanding(campaign.id, platform)
      overviewLog.info(`despliegue encargado vía ${res.accessPath} en ${platform}`)
      setNotice(`Despliegue encargado vía ${res.accessPath} en ${platform}. El agente lo ejecuta en el chat; sigue el progreso ahí.`)
      if (res.connectIntent) {
        setNotice(`Para ${platform}, la vía es iniciar sesión: pulsa «${res.connectIntent.buttonLabel}» en Conectores y aprueba el acceso. El agente ya tiene la landing preparada.`)
      }
      await load()
    } catch (e) {
      overviewLog.error(`no se pudo encargar el despliegue en ${platform}`, errorMessage(e))
      setNotice(e instanceof Error ? e.message : "No se pudo encargar el despliegue")
    } finally {
      setDeploying(null)
    }
  }

  const { input } = campaign
  return (
    <div className="pad" style={{ maxWidth: 900, display: "flex", flexDirection: "column", gap: 16 }}>
      <div>
        <h2 className="section-title">Resumen de la campaña</h2>
        <p className="muted" style={{ margin: 0 }}>{input.prompt}</p>
      </div>

      <div className="grid-cards" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(240px,1fr))" }}>
        <section className="card" style={{ padding: 16 }}>
          <div className="micro" style={{ marginBottom: 8 }}>Ficha del producto</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13.5 }}>
            <div><span className="muted">Nombre:</span> {input.appName ?? "—"}</div>
            <div><span className="muted">Web:</span> {input.appUrl ? <a href={input.appUrl} target="_blank" rel="noreferrer">{input.appUrl}</a> : "—"}</div>
            <div><span className="muted">GitHub:</span> {input.githubRepo ? <a href={input.githubRepo} target="_blank" rel="noreferrer">{input.githubRepo}</a> : "—"}</div>
            <div><span className="muted">Contacto:</span> {input.contactEmail ?? "—"}</div>
            <div><span className="muted">Modo:</span> {input.autonomous === false ? "con revisión manual" : "autónomo"}</div>
          </div>
          <hr className="divider" style={{ margin: "12px 0" }} />
          <div className="micro" style={{ marginBottom: 6 }}>Canales</div>
          <div className="toolbar">{campaign.channelIDs.map((c) => <span key={c} className="chip chip-neutral">{c}</span>)}</div>
          <div className="muted mono" style={{ marginTop: 10, wordBreak: "break-all" }}>{campaign.workspaceDir}</div>
        </section>

        <section className="card" style={{ padding: 16 }}>
          <div className="micro" style={{ marginBottom: 8 }}>Landing en plataforma completa</div>
          <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>Se genera en <span className="mono">landing/</span> y se despliega en Netlify, Vercel o Wix (Computer Use → MCP → sesión con botón Conectar).</p>
          <div className="toolbar">
            {(["netlify", "vercel", "wix"] as HostingPlatformId[]).map((p) => (
              <button key={p} className="btn btn-sm" disabled={deploying !== null} onClick={() => void deploy(p)}>
                {deploying === p ? <Loader2 size={13} className="spin" /> : <Rocket size={13} />} {p}
              </button>
            ))}
            <button className="btn btn-sm btn-ghost" onClick={() => setView({ kind: "connectors" })}><Globe size={13} /> Conectar cuentas</button>
          </div>
          {landings.length > 0 && (
            <div style={{ marginTop: 10, fontSize: 13 }}>
              {landings.map((l) => (
                <div key={l.id} className="toolbar" style={{ gap: 8 }}>
                  <span className="chip chip-info">{l.platform}</span>
                  <span className="chip chip-neutral">{l.status}</span>
                  {l.url && <a href={l.url} target="_blank" rel="noreferrer" className="mono">{l.url}</a>}
                </div>
              ))}
            </div>
          )}
          {notice && <p style={{ fontSize: 13, color: "var(--text-2)", marginBottom: 0 }}>{notice}</p>}
        </section>

        <section className="card" style={{ padding: 16 }}>
          <div className="micro" style={{ marginBottom: 8 }}>Presupuesto de la campaña</div>
          {budget ? (
            <>
              <div style={{ fontSize: 13.5, display: "flex", flexDirection: "column", gap: 4 }}>
                <div>Gasto: <strong>${budget.spentUsd.toFixed(2)}</strong>{budget.capUsd !== undefined && <span className="muted"> / ${budget.capUsd.toFixed(2)}</span>}</div>
                <div className="muted">Tokens: {budget.tokensIn} entrada · {budget.tokensOut} salida</div>
                {budget.overBudget && <span className="chip chip-err">Sobre el tope</span>}
              </div>
              <div className="toolbar" style={{ marginTop: 10 }}>
                <input className="input" style={{ width: 110 }} placeholder="Tope $" inputMode="decimal" value={capInput} onChange={(e) => setCapInput(e.target.value)} />
                <button className="btn btn-sm" onClick={() => { const v = Number(capInput); if (Number.isFinite(v) && v >= 0) void medfex.promotion.setBudgetCap(campaign.id, v).then(setBudget) }}>Fijar tope</button>
              </div>
            </>
          ) : <span className="muted">Sin datos todavía.</span>}
        </section>
      </div>

      <section className="card" style={{ padding: 16 }}>
        <div className="micro" style={{ marginBottom: 8 }}>Cuentas del producto creadas por el agente</div>
        {accounts.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>Ninguna todavía. Cuando el agente cree una, aparecerá aquí (la contraseña nunca se muestra: vive cifrada en la bóveda local).</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column" }}>
            {accounts.map((a, i) => (
              <div key={i} className="row-item" style={{ paddingLeft: 0 }}>
                <KeyRound size={14} style={{ color: "var(--accent)" }} />
                <strong>{a.username}</strong>
                <span className="chip chip-neutral">{a.channelID}</span>
                {a.email && <span className="muted">{a.email}</span>}
                {a.profileUrl && <a href={a.profileUrl} target="_blank" rel="noreferrer" className="mono">{a.profileUrl}</a>}
                <span className="spacer" />
                <span className="chip chip-ok">{a.passwordSet ? "clave en bóveda" : "sin clave"}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
