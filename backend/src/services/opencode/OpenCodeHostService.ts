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
import { connectOpenRouter } from "./OpenRouterConnect.js"
import { createLogger, errorMessage } from "../logger.js"

const hostLog = createLogger("opencode-host")

export class OpenCodeHostService {
  private hostPromise: Promise<OpenCodeHost> | null = null
  private host: OpenCodeHost | null = null

  constructor(private readonly config: BackendConfig) {}

  async ensure(): Promise<OpenCodeHost> {
    if (this.host) return this.host
    if (!this.hostPromise) hostLog.info(`creando el host embebido de OpenCode (db=${this.config.databasePath} nivelSdk=${this.config.logLevel} autoPermiso=${this.config.autoPermission})`)
    if (this.config.openRouterApiKey && !process.env.OPENROUTER_API_KEY) {
      process.env.OPENROUTER_API_KEY = this.config.openRouterApiKey
      hostLog.info("OPENROUTER_API_KEY presente en el entorno del host para los proveedores que la leen de ahí (valor no impreso)")
    }
    this.hostPromise ??= OpenCode.create({
      database: { path: this.config.databasePath },
      ...(this.config.openRouterApiKey ? { config: { content: JSON.stringify({ provider: { openrouter: { options: { apiKey: this.config.openRouterApiKey } } } }) } } : {}),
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
        try {
          await h.plugin(createAutoPermissionPlugin())
        } catch (err) {
          hostLog.error("falló el registro del plugin de auto-permiso; cierro el host recién creado para no dejarlo huérfano", err)
          await h.close().catch(() => undefined)
          throw err
        }
        hostLog.info("plugin de auto-permiso registrado en el host")
      }
      if (this.config.openRouterApiKey) {
        try {
          const status = await connectOpenRouter(h, this.config.openRouterApiKey)
          hostLog.info(`OpenRouter: ${status}`)
        } catch (err) {
          hostLog.warn("no se pudo conectar OpenRouter en el SDK (sigo sin ese proveedor; el resto de modelos funciona)", errorMessage(err))
        }
      } else {
        hostLog.debug("sin clave de OpenRouter configurada; ese proveedor queda fuera del catálogo")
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

  async reloadLocation(directory: string): Promise<void> {
    hostLog.info(`recargando Location ${directory} (config/agentes/skills/MCPs)`)
    const host = await this.ensure()
    await host.location.reload({ location: { directory } })
    hostLog.debug(`Location recargado: ${directory}`)
  }

  async close(): Promise<void> {
    if (this.hostPromise) {
      try {
        await this.hostPromise
      } catch {
        hostLog.debug("el host nunca llegó a crearse (error ya registrado al crearlo); nada que cerrar de la promesa pendiente")
      }
    }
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
