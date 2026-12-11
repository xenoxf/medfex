import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { randomBytes } from "node:crypto"
import type { BackendConfig } from "../../types/config.js"
import { createLogger } from "../logger.js"

const configLog = createLogger("config")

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

    const envToken = process.env.MEDFEX_BACKEND_TOKEN?.trim()
    const token =
      overrides.token?.trim() || envToken || this.loadOrCreateToken(join(dataDir, "token"))

    const transportEnv = overrides.transport ?? (process.env.MEDFEX_TRANSPORT as BackendConfig["transport"] | undefined)
    const transport: "ipc" | "http" = transportEnv === "http" || transportEnv === "ipc"
      ? transportEnv
      : process.stdin.isTTY ? "http" : "ipc"

    const portRaw = overrides.port ?? Number(process.env.MEDFEX_BACKEND_PORT ?? 47631)
    const port = Number.isInteger(portRaw) && portRaw >= 0 && portRaw <= 65535 ? portRaw : 47631
    const logLevelRaw = (overrides.logLevel ?? process.env.MEDFEX_LOG_LEVEL ?? "").toLowerCase()
    const logLevel = (["debug", "info", "warn", "error"].includes(logLevelRaw) ? logLevelRaw : "warn") as BackendConfig["logLevel"]
    this.config = {
      transport,
      port,
      host: overrides.host ?? process.env.MEDFEX_BACKEND_HOST ?? "127.0.0.1",
      token,
      dataDir,
      databasePath: overrides.databasePath ?? join(dataDir, "opencode.db"),
      campaignsDir: overrides.campaignsDir ?? join(dataDir, "campaigns"),
      defaultModel: overrides.defaultModel ?? (process.env.MEDFEX_DEFAULT_MODEL || undefined),
      modelFallbacks: overrides.modelFallbacks ?? (process.env.MEDFEX_MODEL_FALLBACKS ? process.env.MEDFEX_MODEL_FALLBACKS.split(",").map((part) => part.trim()).filter(Boolean) : undefined),
      logLevel,
      autoPermission: overrides.autoPermission ?? process.env.MEDFEX_AUTO_PERMISSION !== "false",

      requireApprovalBeforePublish: overrides.requireApprovalBeforePublish ?? process.env.MEDFEX_REQUIRE_APPROVAL === "true",
    }
    const c = this.config
    configLog.info(`configuración resuelta transporte=${c.transport} host=${c.host}:${c.port} dataDir=${c.dataDir} campaignsDir=${c.campaignsDir} database=${c.databasePath} modelo=${c.defaultModel ?? "sin fijar"} fallbacksExplícitos=${c.modelFallbacks?.length ?? 0} logLevelSdk=${c.logLevel} autoPermiso=${c.autoPermission} requiereAprobación=${c.requireApprovalBeforePublish}`)
    configLog.debug("token del backend cargado/generado en <dataDir>/token (0600); nunca se imprime")
  }

  private loadOrCreateToken(path: string): string {
    if (existsSync(path)) {
      const existing = readFileSync(path, "utf8").trim()
      if (existing.length >= 32) return existing
      configLog.warn(`el token en ${path} es demasiado corto (¿truncado?); lo regenero: los clientes con el token anterior necesitarán el nuevo`)
    }
    const token = randomBytes(32).toString("hex")
    writeFileSync(path, token, { mode: 0o600 })
    return token
  }
}
