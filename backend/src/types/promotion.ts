export type ResourceKind = "url" | "githubRepo" | "markdown" | "text" | "image" | "video" | "file"

export type WebsiteMode = "none" | "create" | "existing"

export type PromotionCategory = "technology" | "business" | "product-for-sale" | "freelance" | "professional-services" | "education" | "creators" | "real-estate" | "employment" | "events" | "custom"

export type PromotionGoal = "customers" | "sales" | "clients" | "freelance-contracts" | "employment" | "leads" | "traffic" | "audience" | "awareness" | "signups" | "launch" | "partners" | "investors" | "subscribers" | "local-visibility" | "reputation" | "bookings" | "visibility" | "collaborators" | "custom"

export interface AppResource {
  kind: ResourceKind
  label?: string

  url?: string

  content?: string

  base64?: string
  path?: string
  mime?: string
}

export type PromotionResource = AppResource

export interface PromotionInput {

  prompt: string

  autonomous?: boolean
  targetName?: string
  targetUrl?: string
  targetCategory?: string
  category?: PromotionCategory
  goal?: PromotionGoal
  location?: string
  objective?: string
  services?: string[]
  skills?: string[]
  availability?: string
  priceInfo?: string
  appName?: string
  appUrl?: string
  githubRepo?: string

  contactEmail?: string
  tagline?: string

  audienceHint?: string
  locale?: string

  channelIDs?: string[]
  resources?: AppResource[]
  constraints?: string[]
  websiteMode?: WebsiteMode
}

export type CampaignStatus =
  | "draft"
  | "researching"
  | "waiting"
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

export type LoginTier = "none" | "agent-account" | "user-login"

export type ChannelKind = "launch" | "community" | "directory" | "social" | "marketplace" | "jobs" | "events" | "content"

export type AutomationMode = "api" | "browser" | "computer_use" | "manual"

export type ChannelAccess = "no-account" | "free-account" | "paid-account" | "manual-submission" | "api-supported"

export type ChannelCostTier = "free" | "freemium" | "paid"

export interface PromotionChannel {
  id: string
  name: string
  url: string
  kind: ChannelKind

  automation: AutomationMode
  needsAccount: boolean
  loginTier?: LoginTier
  access?: ChannelAccess
  costTier?: ChannelCostTier

  riskLevel: "low" | "medium" | "high"
  bestFor: string[]
  categories?: PromotionCategory[]
  goals?: PromotionGoal[]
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

export interface AccountRecord {
  channelID: string
  username: string
  email?: string
  profileUrl?: string
  createdAt: number
}

export type HostingPlatformId = "netlify" | "vercel" | "wix"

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

export type ScheduleKind = "queue_release" | "weekly_review" | "repost" | "custom"

export interface ScheduledJob {
  id: string
  campaignID: string
  kind: ScheduleKind
  channelID?: string

  runAt: number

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
  error?: string
}

export interface DraftVariant {
  label: string
  title: string
  body: string
}

export interface ToolchainReport {
  browser: { playwrightMcp: boolean; detail: string }
  computerUse: { installed: boolean; doctorOk: boolean; detail: string; bin?: string; command?: string[]; via?: string }
  mcpServers: Array<{ name: string; status: string }>
  mcpError?: string
}
