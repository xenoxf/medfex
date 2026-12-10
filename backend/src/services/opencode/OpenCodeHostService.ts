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
    this.hostPromise ??= OpenCode.create({
      database: { path: this.config.databasePath },
      log: {
        level: this.config.logLevel,
        emit: (entry: HostLogEntry) => {
          // El sidecar escribe a stderr: stdout queda libre para la línea READY que lee Tauri.
          console.error(`[opencode:${entry.level}] ${entry.message}`)
        },
      },
    }).then(async (h: OpenCodeHost) => {
      // Auto-permiso a nivel SDK: se registra tras crear el host y se ESPERA a que
      // termine su setup (transform de agentes + hook de permisos) antes de servir sesiones.
      if (this.config.autoPermission) await h.plugin(createAutoPermissionPlugin())
      this.host = h
      return h
    })
    try {
      return await this.hostPromise
    } catch (err) {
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
    const host = await this.ensure()
    await host.location.reload({ location: { directory } })
  }

  async close(): Promise<void> {
    const host = this.host
    this.host = null
    this.hostPromise = null
    if (host) await host.close()
  }
}
