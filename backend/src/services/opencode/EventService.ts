import type { OpenCodeHostService } from "./OpenCodeHostService.js"
import type { AppEvent } from "../../types/opencode.js"
import { createLogger, errorMessage } from "../logger.js"

const eventsLog = createLogger("events")

type Listener = (event: AppEvent) => void | Promise<void>

export class EventService {
  private listeners = new Set<Listener>()

  private buffer: AppEvent[] = []
  private static readonly BUFFER_MAX = 500
  private running = false
  private abort: AbortController | null = null
  private loopPromise: Promise<void> | null = null
  private lastEventAt = 0
  droppedListeners = 0
  received = 0

  constructor(private readonly hostService: OpenCodeHostService) {}

  on(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  get listenerCount(): number {
    return this.listeners.size
  }

  async start(): Promise<void> {
    if (this.running) return
    this.running = true
    this.abort = new AbortController()
    eventsLog.info("arrancando el stream de eventos del host (fan-out en proceso)")
    const runningLoop = this.loop()
    this.loopPromise = runningLoop
    void runningLoop.finally(() => {
      if (this.loopPromise === runningLoop) this.loopPromise = null
    }).catch(() => undefined)
  }

  async stop(): Promise<void> {
    eventsLog.info(`parando el stream de eventos (recibidos=${this.received} listenersCaídos=${this.droppedListeners})`)
    this.running = false
    this.abort?.abort()
    this.abort = null
    const pending = this.loopPromise
    if (pending) {
      const finished = await Promise.race([pending.then(() => true).catch(() => true), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 5_000))])
      if (!finished) eventsLog.warn("el bucle de eventos no terminó en 5s tras abortar; quedará retirado cuando el stream cierre")
    }
  }

  private async loop(): Promise<void> {
    let backoffMs = 250
    while (this.running) {
      try {
        const host = await this.hostService.ensure()
        if (!this.abort || this.abort.signal.aborted) this.abort = new AbortController()
        eventsLog.info(`suscrito al stream de eventos del host (listeners=${this.listeners.size})`)
        for await (const event of host.events.subscribe({ signal: this.abort.signal })) {
          this.received++
          this.lastEventAt = Date.now()
          backoffMs = 250
          const appEvent: AppEvent = { type: String((event as { type?: unknown }).type ?? "unknown"), receivedAt: Date.now(), event }
          this.buffer.push(appEvent)
          if (this.buffer.length > EventService.BUFFER_MAX) this.buffer.splice(0, this.buffer.length - EventService.BUFFER_MAX)
          for (const listener of this.listeners) {
            try {
              const result = listener(appEvent) as unknown
              if (result && typeof (result as { catch?: unknown }).catch === "function") {
                void (result as Promise<unknown>).catch((err) => {
                  this.droppedListeners++
                  eventsLog.warn(`un listener falló con el evento ${appEvent.type} (caídos acumulados=${this.droppedListeners})`, errorMessage(err))
                })
              }
            } catch (err) {
              this.droppedListeners++
              eventsLog.warn(`un listener falló con el evento ${appEvent.type} (caídos acumulados=${this.droppedListeners})`, errorMessage(err))
            }
          }
        }
        if (this.running) {
          eventsLog.warn(`stream de eventos cerrado por el host, re-suscribo en ${backoffMs}ms`)
          await new Promise((r) => setTimeout(r, backoffMs))
          backoffMs = Math.min(backoffMs * 2, 10_000)
        }
      } catch (err) {
        if (!this.running) break
        eventsLog.error(`stream de eventos caído, reintento en ${backoffMs}ms`, errorMessage(err))
        await new Promise((r) => setTimeout(r, backoffMs))
        backoffMs = Math.min(backoffMs * 2, 10_000)
      }
    }
    eventsLog.debug("bucle de eventos terminado")
  }

  recent(limit = 100, since?: number): AppEvent[] {
    if (!(limit > 0)) return []
    const all = since ? this.buffer.filter((e) => e.receivedAt >= since) : this.buffer
    return all.slice(-Math.min(limit, EventService.BUFFER_MAX))
  }

  stats() {
    return { received: this.received, lastEventAt: this.lastEventAt || null, listeners: this.listeners.size, droppedListeners: this.droppedListeners }
  }
}
