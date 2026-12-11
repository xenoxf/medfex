import { createInterface, type Interface } from "node:readline"
import type { Readable, Writable } from "node:stream"
import type { EventService } from "../services/opencode/EventService.js"
import type { RequestDispatcher } from "./RequestDispatcher.js"
import { createLogger } from "../services/logger.js"
import { MAX_IPC_FRAME_CHARS, megabytesOf } from "./limits.js"

const ipcLog = createLogger("ipc")

export interface IpcServerOptions { maxFrameChars?: number }

export interface IpcRequestFrame {
  id: number
  method: string
  path: string
  body?: unknown
}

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
    options: IpcServerOptions = {},
  ) {
    this.maxFrameChars = options.maxFrameChars ?? MAX_IPC_FRAME_CHARS
  }

  private readonly maxFrameChars: number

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
    try {
      await this.onShutdown()
    } catch (err) {
      ipcLog.error("la secuencia de apagado lanzó un error (el proceso termina igualmente)", err instanceof Error ? err.message : err)
    }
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
    if (trimmed.length > this.maxFrameChars) {
      ipcLog.warn(`frame IPC ${id} demasiado grande (${trimmed.length} chars, máx ${this.maxFrameChars}): respondo 413`)
      this.write({ id, status: 413, payload: { error: { code: "PAYLOAD_TOO_LARGE", message: `La petición es demasiado grande (máx ${megabytesOf(this.maxFrameChars)} MB): reduce los archivos adjuntos o adjúntalos por separado` } } })
      return
    }
    ipcLog.debug(`frame ${id} recibido: ${frame.method} ${frame.path}`)
    const startedAt = Date.now()
    try {
      const { status, payload } = await this.dispatcher.dispatch({ method: frame.method, path: frame.path, body: frame.body })
      this.write({ id, status, payload })
      ipcLog.debug(`frame ${id} respondido: ${frame.method} ${frame.path} -> ${status} (${Date.now() - startedAt}ms)`)
    } catch (err) {
      ipcLog.error(`frame ${id} (${frame.method} ${frame.path}) explotó fuera del dispatcher; respondo 500 para no dejar al cliente esperando`, err)
      this.write({ id, status: 500, payload: { error: { code: "INTERNAL_ERROR", message: "Error interno del servidor" } } })
    }
  }
}
