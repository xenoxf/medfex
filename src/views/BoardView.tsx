import { useEffect, useMemo, useState } from "react"
import { CalendarClock, FileText, Plus, Search } from "lucide-react"
import { useAppStore } from "../store"
import { createLogger } from "../services/logger"
import type { Campaign, CampaignStatus } from "../types/promotion"

const STATUS_LABEL: Record<CampaignStatus, { text: string; cls: string }> = {
  draft: { text: "Borrador", cls: "chip-neutral" },
  researching: { text: "Trabajando", cls: "chip-info" },
  ready_to_review: { text: "Lista para revisar", cls: "chip-warn" },
  approved: { text: "Aprobada", cls: "chip-accent" },
  publishing: { text: "Publicando", cls: "chip-accent" },
  done: { text: "Completada", cls: "chip-ok" },
  failed: { text: "Falló", cls: "chip-err" },
  archived: { text: "Archivada", cls: "chip-neutral" },
}

function fmtDate(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, { day: "numeric", month: "short" })
}

function PaperCard({ campaign, index, onOpen }: { campaign: Campaign; index: number; onOpen: () => void }) {
  const title = campaign.input.appName ?? campaign.slug
  const desc = campaign.input.tagline ?? campaign.input.prompt
  const status = STATUS_LABEL[campaign.status]
  const rotate = [-0.8, 0.6, -0.4, 0.9, -0.6][index % 5]
  return (
    <button className="paper-note" style={{ ["--tilt" as string]: `${rotate}deg` }} onClick={onOpen} title={desc}>
      <div className="toolbar" style={{ gap: 6 }}>
        <span className={`chip ${status.cls}`}>{status.text}</span>
        <span className="spacer" />
        <span style={{ fontSize: 11.5, color: "var(--text-3)" }}>{fmtDate(campaign.createdAt)}</span>
      </div>
      <span className="paper-title">{title}</span>
      <p className="desc">{desc}</p>
      <div className="meta">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><FileText size={12} /> {campaign.draftIDs.length} borradores</span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><CalendarClock size={12} /> {campaign.channelIDs.length} canales</span>
        {campaign.input.appUrl && <span className="mono">{campaign.input.appUrl.replace(/^https?:\/\//, "").slice(0, 28)}</span>}
      </div>
    </button>
  )
}

const boardLog = createLogger("board")

export default function BoardView() {
  const campaigns = useAppStore((s) => s.campaigns)
  const backendOk = useAppStore((s) => s.backendOk)
  const refreshCampaigns = useAppStore((s) => s.refreshCampaigns)
  const setView = useAppStore((s) => s.setView)
  const [query, setQuery] = useState("")

  useEffect(() => {
    boardLog.debug("montando tablero: refresco de campañas")
    void refreshCampaigns()
  }, [refreshCampaigns])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return campaigns
    return campaigns.filter((c) =>
      [c.input.appName, c.input.prompt, c.input.tagline, c.slug].some((v) => v?.toLowerCase().includes(q)),
    )
  }, [campaigns, query])

  return (
    <div className="central-scroll">
      <h1 className="board-title">Tus campañas</h1>

      <div className="board-head">
        <div style={{ position: "relative", flex: 1, maxWidth: 520 }}>
          <Search size={15} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--text-3)" }} />
          <input
            className="input"
            style={{ paddingLeft: 32 }}
            placeholder="Buscar campañas por nombre o descripción…"
            aria-label="Buscar campañas"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {backendOk === false && (
        <div style={{ padding: "0 var(--gutter)" }}>
          <div className="card" style={{ padding: "14px 18px", borderColor: "var(--warn)", background: "var(--warn-soft)" }}>
            <strong>Backend no disponible.</strong>{" "}
            <span className="muted">El worker no respondió. En escritorio, `npm run tauri dev` lo compila y arranca solo; en navegador dev, deja corriendo `npm run backend:dev` en otra terminal.</span>{" "}
            <button className="btn" onClick={() => void refreshCampaigns()} style={{ marginLeft: 8 }}>Reintentar</button>
          </div>
        </div>
      )}

      {backendOk === null ? (
        <div className="notes-grid" aria-label="Cargando campañas">
          <div className="skeleton" />
          <div className="skeleton" />
        </div>
      ) : filtered.length === 0 ? (
        <div style={{ padding: "26px var(--gutter)" }}>
          <div className="empty-note">
            <div style={{ fontSize: 15, fontWeight: 600, color: "var(--text)", marginBottom: 6 }}>
              {campaigns.length === 0 ? "Todavía no hay campañas" : "Sin resultados para tu búsqueda"}
            </div>
            <p style={{ margin: "0 0 14px" }}>Crea la primera y el agente hace el resto.</p>
            {campaigns.length === 0 && (
              <button className="btn btn-primary" onClick={() => setView({ kind: "new" })}>
                <Plus size={15} /> Crear tu primera campaña
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="notes-grid">
          {filtered.map((c, i) => (
            <PaperCard key={c.id} campaign={c} index={i} onOpen={() => setView({ kind: "campaign", id: c.id })} />
          ))}
        </div>
      )}
    </div>
  )
}
