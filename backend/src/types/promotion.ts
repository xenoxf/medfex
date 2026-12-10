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
  appName?: string
  appUrl?: string
  githubRepo?: string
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

export interface ToolchainReport {
  browser: { playwrightMcp: boolean; detail: string }
  computerUse: { installed: boolean; doctorOk: boolean; detail: string }
  mcpServers: Array<{ name: string; status: string }>
}
