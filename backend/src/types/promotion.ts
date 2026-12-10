/** Tipos del dominio "promocionar mi app": entrada del usuario -> campaña -> borradores -> publicación aprobada. */

export type ResourceKind = "url" | "githubRepo" | "markdown" | "text" | "image" | "file"

export interface AppResource {
  kind: ResourceKind
  label?: string
  /** Para kind=url|githubRepo */
  url?: string
  /** Contenido en texto (markdown/text) o nombre de archivo destino */
  content?: string
  /** Para kind=image|file: binario en base64 (la UI lo lee del disco y lo manda así) */
  base64?: string
  path?: string
  mime?: string
}

export interface PromotionInput {
  /** Lo que escribió la persona, ej: "quiero que promociones mi app" */
  prompt: string
  /**
   * Autonomía (default true): la instrucción inicial ES la autorización completa —
   * el agente crea cuentas del producto, genera assets y publica sin pedir
   * aprobación por borrador. Pon false para el flujo antiguo con revisión manual.
   */
  autonomous?: boolean
  appName?: string
  appUrl?: string
  githubRepo?: string
  /** Email de contacto del producto para crear cuentas en plataformas (si se aporta). */
  contactEmail?: string
  tagline?: string
  /** Pistas libres: público, categoría, tono. Ej: "devs indie, tono directo, sin humo" */
  audienceHint?: string
  locale?: string
  /** Canales del catálogo elegidos por la persona; si faltan, el agente recomienda. */
  channelIDs?: string[]
  resources?: AppResource[]
  constraints?: string[]
}

export type CampaignStatus =
  | "draft"
  | "researching"
  | "ready_to_review"
  | "approved"
  | "publishing"
  | "done"
  | "failed"
  | "archived"

export interface Campaign {
  id: string
  slug: string
  status: CampaignStatus
  createdAt: number
  updatedAt: number
  input: PromotionInput
  workspaceDir: string
  briefPath: string
  sessionID?: string
  channelIDs: string[]
  draftIDs: string[]
}

export type ChannelKind = "launch" | "community" | "directory" | "social" | "marketplace"
export type AutomationMode = "api" | "browser" | "computer_use" | "manual"

export interface PromotionChannel {
  id: string
  name: string
  url: string
  kind: ChannelKind
  /** Cómo se puede publicar (siempre con aprobación humana previa, ver ApprovalGateService). */
  automation: AutomationMode
  needsAccount: boolean
  /** "high" = la plataforma penaliza el spam/autoposting: publicar con cuidado y a mano si hace falta. */
  riskLevel: "low" | "medium" | "high"
  bestFor: string[]
  rulesUrl?: string
  notes: string
}

export type DraftStatus = "draft" | "pending_approval" | "approved" | "published" | "rejected"

export interface Draft {
  id: string
  campaignID: string
  channelID: string
  title: string
  body: string
  /** Variantes A/B del mismo borrador (la ganadora se marca copiando title/body) */
  variants?: DraftVariant[]
  status: DraftStatus
  createdAt: number
  updatedAt: number
  publishedUrl?: string
}

export interface AuditEntry {
  ts: number
  campaignID?: string
  sessionID?: string
  action: string
  detail?: Record<string, unknown>
}

export type PermissionClass = "publish" | "external_write" | "browser" | "computer_use" | "safe"

/** Cuenta creada por el agente para el producto en una plataforma. La contraseña SOLO vive en el workspace local (.accounts.json, 0600); la API la redacta. */
export interface AccountRecord {
  channelID: string
  username: string
  email?: string
  profileUrl?: string
  createdAt: number
}

/** Plataformas completas (no VPS vacíos) donde el agente puede publicar la landing/sitio. */
export type HostingPlatformId = "netlify" | "vercel" | "wix"

/**
 * Vías de acceso a una plataforma externa, en el orden que fijó el producto:
 * 1. computer_use  — el agente maneja el navegador/escritorio con la cuenta del producto.
 * 2. mcp           — MCP oficial de la plataforma con la cuenta ya conectada (botón "Conectar" tipo ChatGPT).
 * 3. user_session  — la persona inicia sesión con el botón de la app; el agente continúa en esa sesión.
 * Se usa computer_use siempre que el modelo resista; mcp/user_session son el respaldo
 * cuando la plataforma exige OAuth/seguridad extra o el modelo no llega con Computer Use.
 */
export type AccessPathType = "computer_use" | "mcp" | "user_session"

export interface ConnectorPlatform {
  id: HostingPlatformId
  name: string
  mcpUrl: string
  mcpServerName: string
  loginUrl: string
  docsUrl: string
  authType: "oauth"
  notes: string
}

export interface ConnectIntent {
  platform: HostingPlatformId
  buttonLabel: string
  authUrl: string
  mcpUrl: string
  instructions: string
  status: "awaiting_user_signin"
}

export type LandingStatus = "generated" | "deploy_requested" | "deploying" | "live" | "blocked" | "failed"

export interface LandingSite {
  id: string
  campaignID: string
  platform: HostingPlatformId
  status: LandingStatus
  accessPath?: AccessPathType
  localDir: string
  url?: string
  createdAt: number
  updatedAt: number
}

/** Trabajo programado de una campaña (colas de launch, revisión semanal, reposts). */
export type ScheduleKind = "queue_release" | "weekly_review" | "repost" | "custom"

export interface ScheduledJob {
  id: string
  campaignID: string
  kind: ScheduleKind
  channelID?: string
  /** epoch ms de la próxima ejecución */
  runAt: number
  /** si >0, se reprograma cada N días tras ejecutarse (revisión semanal = 7) */
  recurDays?: number
  text?: string
  status: "pending" | "running" | "done" | "failed" | "cancelled"
  runs: number
  lastRunAt?: number
  lastError?: string
  createdAt: number
}

export interface AppNotification {
  id: string
  campaignID?: string
  channelID?: string
  title: string
  body: string
  kind: "job_due" | "published" | "blocked" | "info"
  read: boolean
  createdAt: number
}

/** --- Crecimiento/medición (puntos 4,5,8,9,10,12,13) --- */

export type AssetKind = "logo" | "gallery" | "og-image" | "screenshot" | "video" | "favicon"
export type AssetAction = "existing" | "generate" | "capture" | "record"

export interface AssetTask {
  channelID?: string
  kind: AssetKind
  spec: string
  action: AssetAction
  path?: string
}

export type ReplyStatus = "new" | "suggested" | "sent" | "ignored"

export interface CampaignReply {
  id: string
  campaignID: string
  channelID: string
  author?: string
  text: string
  url?: string
  suggestedReply?: string
  status: ReplyStatus
  createdAt: number
}

export interface ChannelMetric {
  channelID: string
  campaignID: string
  ts: number
  status: "published" | "blocked" | "queued"
  clicks?: number
  signups?: number
  /** calidad percibida 0..5 que reporta el agente al cerrar el canal */
  quality?: number
  url?: string
}

export interface CopyWinner {
  id: string
  channelID: string
  title: string
  body: string
  performance?: string
  createdAt: number
}

export interface PublicationRecord {
  appKey: string
  channelID: string
  titleHash: string
  url?: string
  campaignID: string
  ts: number
}

export interface ChannelHealth {
  channelID: string
  url: string
  checkedAt: number
  ok: boolean
  httpStatus?: number
  stale: boolean
}

export interface CampaignBudget {
  campaignID: string
  capUsd?: number
  spentUsd: number
  tokensIn: number
  tokensOut: number
  overBudget: boolean
}

export interface DraftVariant {
  label: string
  title: string
  body: string
}

export interface ToolchainReport {
  browser: { playwrightMcp: boolean; detail: string }
  computerUse: { installed: boolean; doctorOk: boolean; detail: string }
  mcpServers: Array<{ name: string; status: string }>
}
