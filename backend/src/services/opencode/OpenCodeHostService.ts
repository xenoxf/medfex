import { OpenCode } from "@opencode/sdk"

interface HostLogEntry {
  level: string
  message: string
  attributes?: Readonly<Record<string, unknown>>
  cause?: unknown
}
import type { BackendConfig } from "../../types/config.js"
import type { OpenCodeHost } from "../../types/opencode.js"
import { notReady } from "../errors.js"
import { createAutoPermissionPlugin } from "./AutoPermissionPlugin.js"
import { createLogger, errorMessage } from "../logger.js"

const hostLog = createLogger("opencode-host")

/**
 * Dueño del ciclo de vida del host OpenCode embebido (@opencode/sdk, in-process,
 * sin listener HTTP propio). Todos los demás servicios OpenCode reciben el host
 * a través de `host()` y nunca crean clientes por su cuenta.
 */
export class OpenCodeHostService {
  private hostPromise: Promise<OpenCodeHost> | null = null
  private host: OpenCodeHost | null = null

  constructor(private readonly config: BackendConfig) {}

  /** Crea (una sola vez) el host embebido. Idempotente y safe ante llamadas concurrentes. */
  async ensure(): Promise<OpenCodeHost> {
    if (this.host) return this.host
    if (!this.hostPromise) hostLog.info(`creando el host embebido de OpenCode (db=${this.config.databasePath} nivelSdk=${this.config.logLevel} autoPermiso=${this.config.autoPermission})`)
    this.hostPromise ??= OpenCode.create({
      database: { path: this.config.databasePath },
      log: {
        level: this.config.logLevel,
        emit: (entry: HostLogEntry) => {
          const message = entry.cause ? `${entry.message} causa=${errorMessage(entry.cause)}` : entry.message
          if (entry.level === "error") hostLog.error(`sdk: ${message}`, entry.attributes ?? {})
          else if (entry.level === "warn") hostLog.warn(`sdk: ${message}`, entry.attributes ?? {})
          else if (entry.level === "info") hostLog.info(`sdk: ${message}`)
          else hostLog.debug(`sdk: ${message}`)
        },
      },
    }).then(async (h: OpenCodeHost) => {
      if (this.config.autoPermission) {
        await h.plugin(createAutoPermissionPlugin())
        hostLog.info("plugin de auto-permiso registrado en el host")
      }
      this.host = h
      hostLog.info("host embebido listo")
      return h
    })
    try {
      return await this.hostPromise
    } catch (err) {
      hostLog.error("no se pudo crear el host embebido; limpio la promesa para reintentar en la próxima llamada", err)
      this.hostPromise = null
      throw err
    }
  }

  /** Host ya creado; lanza NOT_READY si aún no se llamó a ensure(). */
  hostNow(): OpenCodeHost {
    if (!this.host) throw notReady()
    return this.host
  }

  get ready(): boolean {
    return this.host !== null
  }

  async serverInfo() {
    const host = await this.ensure()
    return host.server.info()
  }

  /**
   * Fuerza la (re)carga de config/agentes/skills/MCPs de un Location.
   * Necesario tras instalar la plantilla .opencode en un workspace nuevo:
   * el host embebido cachea la primera carga del Location.
   */
  async reloadLocation(directory: string): Promise<void> {
    hostLog.info(`recargando Location ${directory} (config/agentes/skills/MCPs)`)
    const host = await this.ensure()
    await host.location.reload({ location: { directory } })
    hostLog.debug(`Location recargado: ${directory}`)
  }

  async close(): Promise<void> {
    const host = this.host
    this.host = null
    this.hostPromise = null
    if (host) {
      hostLog.info("cerrando el host embebido")
      await host.close()
      hostLog.info("host embebido cerrado")
    } else {
      hostLog.debug("close llamado sin host creado: nada que cerrar")
    }
  }
}
