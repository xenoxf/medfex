export interface BackendConfig {

  transport?: "ipc" | "http"

  port: number
  host: string

  token: string

  auth?: "token" | "none"

  corsOrigins?: string[]

  dataDir: string

  databasePath: string

  campaignsDir: string

  defaultModel?: string

  modelFallbacks?: string[]

  openRouterApiKey?: string

  logLevel: "debug" | "info" | "warn" | "error"

  autoPermission: boolean

  requireApprovalBeforePublish: boolean

  sttEngine?: "auto" | "whispercpp" | "faster-whisper"

  sttDir?: string

  whisperCppBin?: string

  whisperModel?: string

  sttPython?: string

  sttModel?: string

  sttLanguage?: string

  sttDeepFilter?: boolean
}
