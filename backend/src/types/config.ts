export interface BackendConfig {

  transport?: "ipc" | "http"

  port: number
  host: string

  token: string

  dataDir: string

  databasePath: string

  campaignsDir: string

  defaultModel?: string

  modelFallbacks?: string[]

  openRouterApiKey?: string

  logLevel: "debug" | "info" | "warn" | "error"

  autoPermission: boolean

  requireApprovalBeforePublish: boolean
}
