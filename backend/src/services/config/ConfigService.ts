import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { randomBytes } from "node:crypto"
import type { BackendConfig } from "../../types/config.js"
import { createLogger } from "../logger.js"

const configLog = createLogger("config")

export const DEFAULT_MODEL = "openrouter/meta/muse-ember-1.1:free"

export const MUSE_EMBER_FREE_REFS = [
  { providerID: "openrouter", id: "meta/muse-ember-1.1:free" },
  { providerID: "opencode", id: "muse-ember-1.1-free" },
] as const

export const SUBQ_SAVANT_FREE_REF = { providerID: "opencode", id: "subq-savant-1.4-free" } as const

export const FALLBACK_MODEL_REFS = [...MUSE_EMBER_FREE_REFS, SUBQ_SAVANT_FREE_REF] as const

export const MUSE_EMBER_FREE_FALLBACKS = ["opencode/muse-ember-1.1-free", DEFAULT_MODEL, "opencode/subq-savant-1.4-free"] as const

export function isMuseEmberFreeModel(ref: { providerID: string; id: string }): boolean {
  return MUSE_EMBER_FREE_REFS.some((candidate) => candidate.providerID === ref.providerID && candidate.id === ref.id)
}

export function isAllowedModel(ref: { providerID: string; id: string }): boolean {
  return FALLBACK_MODEL_REFS.some((candidate) => candidate.providerID === ref.providerID && candidate.id === ref.id)
}

export class ConfigService {
  readonly config: BackendConfig

  constructor(overrides: Partial<BackendConfig> = {}) {
    const requestedDataDir = resolve(
      overrides.dataDir ??
        process.env.MEDFEX_DATA_DIR ??
        join(homedir(), ".local", "share", "medfex"),
    )
    const ensureDataDir = (candidate: string): string | null => {
      try {
        mkdirSync(candidate, { recursive: true })
        mkdirSync(join(candidate, "campaigns"), { recursive: true })
        return candidate
      } catch {
        return null
      }
    }
    const dataDir = ensureDataDir(requestedDataDir) ?? ensureDataDir(join(tmpdir(), "medfex")) ?? ensureDataDir(join(process.cwd(), ".medfex-data")) ?? requestedDataDir
    if (dataDir !== requestedDataDir) configLog.warn(`MEDFEX_DATA_DIR ${requestedDataDir} no es escribible; uso ${dataDir} (efímero: las campañas se perderán al reiniciar/desplegar si no montas un disco persistente ahí)`)

    const envToken = process.env.MEDFEX_BACKEND_TOKEN?.trim()
    const auth: BackendConfig["auth"] = overrides.auth ?? ((process.env.MEDFEX_AUTH ?? "").trim().toLowerCase() === "none" ? "none" : "token")
    const token =
      auth === "none" ? (overrides.token?.trim() || envToken || "") : (overrides.token?.trim() || envToken || this.loadOrCreateToken(join(dataDir, "token")))

    const transportEnv = overrides.transport ?? (process.env.MEDFEX_TRANSPORT as BackendConfig["transport"] | undefined)
    const transport: "ipc" | "http" = transportEnv === "http" || transportEnv === "ipc"
      ? transportEnv
      : process.stdin.isTTY ? "http" : "ipc"

    const corsOrigins = (overrides.corsOrigins ?? (process.env.MEDFEX_CORS_ORIGINS ?? "").split(",")).map((origin) => origin.trim().replace(/\/+$/, "")).filter(Boolean)
    const portEnv = process.env.MEDFEX_BACKEND_PORT?.trim() || process.env.PORT?.trim() || ""
    const portRaw = overrides.port ?? Number(portEnv || 47631)
    const port = Number.isInteger(portRaw) && portRaw >= 0 && portRaw <= 65535 ? portRaw : 47631
    const logLevelRaw = (overrides.logLevel ?? process.env.MEDFEX_LOG_LEVEL ?? "").toLowerCase()
    const logLevel = (["debug", "info", "warn", "error"].includes(logLevelRaw) ? logLevelRaw : "warn") as BackendConfig["logLevel"]
    this.config = {
      transport,
      port,
      host: overrides.host ?? process.env.MEDFEX_BACKEND_HOST ?? "127.0.0.1",
      token,
      auth,
      corsOrigins,
      dataDir,
      databasePath: overrides.databasePath ?? join(dataDir, "opencode.db"),
      campaignsDir: overrides.campaignsDir ?? join(dataDir, "campaigns"),
      defaultModel: DEFAULT_MODEL,
      modelFallbacks: [...MUSE_EMBER_FREE_FALLBACKS],
      openRouterApiKey: overrides.openRouterApiKey ?? (process.env.OPENROUTER_API_KEY?.trim() || process.env.MEDFEX_OPENROUTER_API_KEY?.trim() || this.loadOpenRouterKey(join(dataDir, "openrouter.key"))),
      logLevel,
      autoPermission: overrides.autoPermission ?? process.env.MEDFEX_AUTO_PERMISSION !== "false",

      requireApprovalBeforePublish: overrides.requireApprovalBeforePublish ?? process.env.MEDFEX_REQUIRE_APPROVAL === "true",
      sttEngine: overrides.sttEngine ?? (process.env.MEDFEX_STT_ENGINE === "whispercpp" || process.env.MEDFEX_STT_ENGINE === "faster-whisper" ? process.env.MEDFEX_STT_ENGINE : "auto"),
      sttDir: overrides.sttDir ?? (process.env.MEDFEX_STT_DIR?.trim() || join(dataDir, "stt")),
      whisperCppBin: overrides.whisperCppBin ?? (process.env.MEDFEX_WHISPER_BIN?.trim() || undefined),
      whisperModel: overrides.whisperModel ?? (process.env.MEDFEX_WHISPER_MODEL?.trim() || undefined),
      sttPython: overrides.sttPython ?? (process.env.MEDFEX_STT_PYTHON?.trim() || undefined),
      sttModel: overrides.sttModel ?? (process.env.MEDFEX_STT_MODEL?.trim() || "small"),
      sttLanguage: overrides.sttLanguage ?? (process.env.MEDFEX_STT_LANG?.trim() || "es"),
      sttDeepFilter: overrides.sttDeepFilter ?? process.env.MEDFEX_STT_DEEPFILTER === "1",
    }
    const c = this.config
    const attemptedModel = overrides.defaultModel ?? (process.env.MEDFEX_DEFAULT_MODEL?.trim() || undefined)
    if (attemptedModel && attemptedModel !== DEFAULT_MODEL) configLog.warn(`modelo distinto de Muse Ember 1.1 Free pedido (${attemptedModel}); la app usa siempre ${DEFAULT_MODEL}`)
    if (overrides.modelFallbacks?.length || process.env.MEDFEX_MODEL_FALLBACKS?.trim()) configLog.warn("fallbacks de modelo pedidos por configuración; la app usa siempre Muse Ember 1.1 Free y, solo si falla, SubQ Savant 1.4 Free")
    configLog.info(`configuración resuelta transporte=${c.transport} host=${c.host}:${c.port} dataDir=${c.dataDir} campaignsDir=${c.campaignsDir} database=${c.databasePath} modelo=${c.defaultModel ?? "sin fijar"} fallbacksExplícitos=${c.modelFallbacks?.length ?? 0} openRouter=${c.openRouterApiKey ? "clave presente (no impresa)" : "sin clave"} logLevelSdk=${c.logLevel} autoPermiso=${c.autoPermission} requiereAprobación=${c.requireApprovalBeforePublish}`)
    configLog.debug("token del backend cargado/generado en <dataDir>/token (0600); nunca se imprime")
  }

  private loadOpenRouterKey(path: string): string | undefined {
    if (!existsSync(path)) return undefined
    try {
      const key = readFileSync(path, "utf8").trim()
      if (!key) return undefined
      configLog.info("clave de OpenRouter leída del fichero local de datos (0600); su valor nunca se imprime")
      return key
    } catch (err) {
      configLog.warn("no se pudo leer el fichero local de la clave de OpenRouter; sigo sin ese proveedor", err instanceof Error ? err.message : String(err))
      return undefined
    }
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
