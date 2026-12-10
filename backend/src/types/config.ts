export interface BackendConfig {
  /** Puerto HTTP local (solo loopback). Lo fija el sidecar de Tauri; default 47631. */
  port: number
  host: string
  /** Token Bearer que exige la API local. Nunca sale de la máquina. */
  token: string
  /** Directorio de datos de la app (sesiones OpenCode, campañas, auditoría). */
  dataDir: string
  /** SQLite del host OpenCode embebido. */
  databasePath: string
  /** Directorio donde viven las campañas/workspace de cada promoción. */
  campaignsDir: string
  /** Modelo por defecto "provider/model" (opcional; si falta usa el de OpenCode). */
  defaultModel?: string
  /** Nivel de log del host embebido. */
  logLevel: "debug" | "info" | "warn" | "error"
  /** Auto-permiso en el host del SDK (plugin agent.transform + hook evaluate). Default: true. */
  autoPermission: boolean
  /** Si true, ApprovalGate degrada "always"->"once" al publicar. Default: false (auto-permiso del usuario). */
  requireApprovalBeforePublish: boolean
}
