export interface BackendConfig {
  /**
   * Transporte activo. `ipc` (default en la app empaquetada): stdin/stdout por
   * tuberías con el proceso Rust padre, sin red. `http`: servidor loopback de
   * desarrollo opt-in (solo cuando se lanza a mano en una terminal).
   */
  transport?: "ipc" | "http"
  /** Puerto HTTP local (solo loopback). Solo se usa en modo http de desarrollo; default 47631. */
  port: number
  host: string
  /** Token Bearer que exige el servidor HTTP de desarrollo. En IPC no se usa (la tubería es el límite de confianza). */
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
