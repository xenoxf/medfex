import { createInterface, type Interface } from "node:readline"
import type { Readable, Writable } from "node:stream"
import type { EventService } from "../services/opencode/EventService.js"
import type { RequestDispatcher } from "./RequestDispatcher.js"
import { createLogger } from "../services/logger.js"

const ipcLog = createLogger("ipc")

/** Margen sobre el límite de body HTTP (32MB): un frame IPC puede traer base64 + envoltorio JSON. */
const MAX_FRAME_CHARS = 48 * 1024 * 1024

export interface IpcRequestFrame {
  id: number
  method: string
  path: string
  body?: unknown
}

/**
 * Servidor IPC por stdio: tuberías entre Rust (padre) y este worker.
 *
 * Protocolo (NDJSON: un JSON por línea):
 * - entrada (Rust → worker):  `{"id":1,"method":"POST","path":"/api/...","body":{...}}`
 * - salida (worker → Rust):   `{"id":1,"status":200,"payload":...}`   (respuesta)
 * - salida (worker → Rust):   `{"event":{...}}`                       (evento OpenCode, fan-out en vivo)
 * - salida (worker → Rust):   `{"ready":{...}}`                       (primer frame al arrancar)
 * - stderr: logs humanos. stdout es SOLO IPC (todo console.log se redirige a stderr).
 *
 * Sin servidor HTTP, sin puerto, sin token: el límite de confianza es la
 * tubería. Cuando Rust cierra stdin (EOF), se invoca `onShutdown`: la app
 * termina limpia y no queda ningún proceso escuchando huérfano.
 *
 * Las peticiones se procesan en paralelo (ids correlativos): un prompt largo
 * no bloquea al resto, igual que en HTTP.
 */
export class IpcServer {
  private rl: Interface | null = null
  private offEvents: (() => void) | null = null
  private stopped = false

  constructor(
    private readonly dispatcher: RequestDispatcher,
    private readonly events: Pick<EventService, "on">,
    private readonly onShutdown: () => void | Promise<void>,
    private readonly input: Readable = process.stdin,
    private readonly output: Writable = process.stdout,
  ) {}

  async start(): Promise<void> {
    console.log = (...args: unknown[]) => console.error(...args)
    console.info = (...args: unknown[]) => console.error(...args)
    ipcLog.info(`transporte IPC iniciado (pid ${process.pid}): stdout reservado al protocolo, logs a stderr`)

    this.offEvents = this.events.on((event) => this.write({ event }))
    this.rl = createInterface({ input: this.input, crlfDelay: Infinity })
    this.rl.on("line", (line) => void this.handleLine(line))
    this.rl.on("close", () => void this.shutdown())
    this.write({ ready: { transport: "ipc", version: "0.1.0", pid: process.pid } })
    ipcLog.info("frame ready enviado a Rust")
  }

  stop(): void {
    ipcLog.debug("cerrando el servidor IPC")
    this.offEvents?.()
    this.offEvents = null
    this.rl?.close()
    this.rl = null
  }

  private async shutdown(): Promise<void> {
    if (this.stopped) return
    this.stopped = true
    ipcLog.info("stdin cerrado (EOF): Rust ha terminado, apago el worker")
    this.stop()
    await this.onShutdown()
  }

  private write(frame: unknown): void {
    try {
      this.output.write(`${JSON.stringify(frame)}\n`)
    } catch (err) {
      ipcLog.debug("no se pudo escribir en stdout IPC (tubería rota); el EOF de stdin disparará el apagado", err instanceof Error ? err.message : err)
    }
  }

  private async handleLine(line: string): Promise<void> {
    const trimmed = line.trim()
    if (!trimmed) return
    let frame: IpcRequestFrame
    try {
      frame = JSON.parse(trimmed) as IpcRequestFrame
    } catch {
      ipcLog.warn("línea no JSON ignorada en stdin IPC")
      return
    }
    const id = typeof frame?.id === "number" ? frame.id : null
    if (id === null || typeof frame.method !== "string" || typeof frame.path !== "string") {
      ipcLog.warn("frame IPC sin id/method/path, ignorado")
      return
    }
    if (trimmed.length > MAX_FRAME_CHARS) {
      ipcLog.warn(`frame IPC ${id} demasiado grande (${trimmed.length} chars): respondo 413`)
      this.write({ id, status: 413, payload: { error: { code: "PAYLOAD_TOO_LARGE", message: "Frame IPC demasiado grande" } } })
      return
    }
    ipcLog.debug(`frame ${id} recibido: ${frame.method} ${frame.path}`)
    const startedAt = Date.now()
    const { status, payload } = await this.dispatcher.dispatch({ method: frame.method, path: frame.path, body: frame.body })
    this.write({ id, status, payload })
    ipcLog.debug(`frame ${id} respondido: ${frame.method} ${frame.path} -> ${status} (${Date.now() - startedAt}ms)`)
  }
}
