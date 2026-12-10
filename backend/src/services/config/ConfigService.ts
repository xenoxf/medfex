import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { randomBytes } from "node:crypto"
import type { BackendConfig } from "../../types/config.js"
import { createLogger } from "../logger.js"

const configLog = createLogger("config")

/**
 * Configuración del backend, por capas de precedencia:
 * env MEDFEX_*  >  defaults seguros.
 * El token se genera una vez y persiste en <dataDir>/token (0600): es el
 * secreto que comparte el sidecar con el proceso Tauri (Rust), nunca llega a la webview.
 */
export class ConfigService {
  readonly config: BackendConfig

  constructor(overrides: Partial<BackendConfig> = {}) {
    const dataDir = resolve(
      overrides.dataDir ??
        process.env.MEDFEX_DATA_DIR ??
        join(homedir(), ".local", "share", "medfex"),
    )
    mkdirSync(dataDir, { recursive: true })
    mkdirSync(join(dataDir, "campaigns"), { recursive: true })

    const token =
      overrides.token ?? process.env.MEDFEX_BACKEND_TOKEN ?? this.loadOrCreateToken(join(dataDir, "token"))

    // Transporte: Pipe (IPC, lo fija Rust vía MEDFEX_TRANSPORT=ipc) vs HTTP de
    // desarrollo. Sin env explícita: terminal interactiva -> http (dev a mano);
    // stdin por tubería -> ipc (lo lanzó un proceso padre).
    const transportEnv = overrides.transport ?? (process.env.MEDFEX_TRANSPORT as BackendConfig["transport"] | undefined)
    const transport: "ipc" | "http" = transportEnv === "http" || transportEnv === "ipc"
      ? transportEnv
      : process.stdin.isTTY ? "http" : "ipc"

    this.config = {
      transport,
      port: overrides.port ?? Number(process.env.MEDFEX_BACKEND_PORT ?? 47631),
      host: overrides.host ?? process.env.MEDFEX_BACKEND_HOST ?? "127.0.0.1",
      token,
      dataDir,
      databasePath: overrides.databasePath ?? join(dataDir, "opencode.db"),
      campaignsDir: overrides.campaignsDir ?? join(dataDir, "campaigns"),
      defaultModel: overrides.defaultModel ?? (process.env.MEDFEX_DEFAULT_MODEL || undefined),
      logLevel: overrides.logLevel ?? (process.env.MEDFEX_LOG_LEVEL as BackendConfig["logLevel"]) ?? "warn",
      autoPermission: overrides.autoPermission ?? process.env.MEDFEX_AUTO_PERMISSION !== "false",
      // Auto-permiso por defecto (decisión del usuario): MEDFEX_REQUIRE_APPROVAL=true lo reactiva.
      requireApprovalBeforePublish: overrides.requireApprovalBeforePublish ?? process.env.MEDFEX_REQUIRE_APPROVAL === "true",
    }
    const c = this.config
    configLog.info(`configuración resuelta transporte=${c.transport} host=${c.host}:${c.port} dataDir=${c.dataDir} campaignsDir=${c.campaignsDir} database=${c.databasePath} modelo=${c.defaultModel ?? "sin fijar"} logLevelSdk=${c.logLevel} autoPermiso=${c.autoPermission} requiereAprobación=${c.requireApprovalBeforePublish}`)
    configLog.debug("token del backend cargado/generado en <dataDir>/token (0600); nunca se imprime")
  }

  private loadOrCreateToken(path: string): string {
    if (existsSync(path)) {
      const existing = readFileSync(path, "utf8").trim()
      if (existing.length >= 32) return existing
    }
    const token = randomBytes(32).toString("hex")
    writeFileSync(path, token, { mode: 0o600 })
    return token
  }
}
