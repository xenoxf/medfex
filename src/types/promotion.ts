/** Espejo frontend de backend/src/types/promotion.ts (fuente de verdad: el backend). */

export type ResourceKind = "url" | "githubRepo" | "markdown" | "text" | "image" | "file"

export interface AppResource {
  kind: ResourceKind
  label?: string
  url?: string
  content?: string
  base64?: string
  path?: string
  mime?: string
}

export interface PromotionInput {
  prompt: string
  appName?: string
  appUrl?: string
  githubRepo?: string
  tagline?: string
  audienceHint?: string
  locale?: string
  channelIDs?: string[]
  resources?: AppResource[]
  constraints?: string[]
}

export type CampaignStatus = "draft" | "researching" | "ready_to_review" | "approved" | "publishing" | "done" | "failed" | "archived"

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

export interface PromotionChannel {
  id: string
  name: string
  url: string
  kind: "launch" | "community" | "directory" | "social" | "marketplace"
  automation: "api" | "browser" | "computer_use" | "manual"
  needsAccount: boolean
  riskLevel: "low" | "medium" | "high"
  bestFor: string[]
  rulesUrl?: string
  notes: string
  score?: number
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

export interface ToolchainReport {
  browser: { playwrightMcp: boolean; detail: string }
  computerUse: { installed: boolean; doctorOk: boolean; detail: string }
  mcpServers: Array<{ name: string; status: string }>
}
