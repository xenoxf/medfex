import { useEffect, useMemo, useState } from "react"
import { CalendarClock, FileText, Plus } from "lucide-react"
import { Banner, EmptyState, SearchField } from "../components/primitives"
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
        <div style={{ flex: 1, maxWidth: 520 }}>
          <SearchField
            value={query}
            onChange={setQuery}
            placeholder="Buscar campañas por nombre o descripción…"
            label="Buscar campañas"
          />
        </div>
      </div>

      {backendOk === false && (
        <div style={{ padding: "0 var(--gutter)" }}>
          <Banner
            tone="warn"
            action={<button className="btn btn-sm" onClick={() => void refreshCampaigns()} aria-label="Reintentar conexión con el backend">Reintentar</button>}
          >
            <strong>Backend no disponible.</strong>{" "}
            <span className="muted">El worker no respondió. En escritorio, `npm run tauri dev` lo compila y arranca solo; en navegador dev, deja corriendo `npm run backend:dev` en otra terminal.</span>
          </Banner>
        </div>
      )}

      {backendOk === null ? (
        <div className="notes-grid" aria-label="Cargando campañas">
          <div className="skeleton" />
          <div className="skeleton" />
        </div>
      ) : filtered.length === 0 ? (
        <div style={{ padding: "26px var(--gutter)" }}>
          {campaigns.length === 0 ? (
            <EmptyState
              title="Todavía no hay campañas"
              action={
                <button className="btn btn-primary" onClick={() => setView({ kind: "new" })}>
                  <Plus size={15} /> Crear tu primera campaña
                </button>
              }
            >
              <p>Crea la primera y el agente hace el resto.</p>
            </EmptyState>
          ) : (
            <EmptyState
              title="Sin resultados para tu búsqueda"
              action={
                <button className="btn" onClick={() => setQuery("")}>
                  Limpiar búsqueda
                </button>
              }
            >
              <p>Nada coincide con “{query.trim()}”.</p>
            </EmptyState>
          )}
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
