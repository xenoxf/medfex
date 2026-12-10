import type { OpenCodeHostService } from "./OpenCodeHostService.js"
import type { AppEvent } from "../../types/opencode.js"

type Listener = (event: AppEvent) => void | Promise<void>

/**
 * Suscripción única al stream de eventos del host embebido con fan-out a
 * listeners en proceso (auditoría, campañas) y a clientes SSE (puente Tauri).
 *
 * Las suscripciones del SDK son live-only (sin replay): si el stream cae, se
 * re-suscribe con backoff. Un listener lento nunca bloquea a los demás:
 * sus errores se aíslan y se cuentan en `droppedListeners`.
 */
export class EventService {
  private listeners = new Set<Listener>()
  private running = false
  private abort: AbortController | null = null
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
    void this.loop()
  }

  async stop(): Promise<void> {
    this.running = false
    this.abort?.abort()
    this.abort = null
  }

  private async loop(): Promise<void> {
    let backoffMs = 250
    while (this.running) {
      try {
        const host = await this.hostService.ensure()
        this.abort = new AbortController()
        for await (const event of host.events.subscribe(undefined, { signal: this.abort.signal })) {
          this.received++
          this.lastEventAt = Date.now()
          backoffMs = 250
          const appEvent: AppEvent = { type: String((event as { type?: unknown }).type ?? "unknown"), receivedAt: Date.now(), event }
          for (const listener of this.listeners) {
            try {
              await listener(appEvent)
            } catch {
              this.droppedListeners++
            }
          }
        }
      } catch (err) {
        if (!this.running) break
        console.error(`[events] stream caído, reintento en ${backoffMs}ms:`, err instanceof Error ? err.message : err)
        await new Promise((r) => setTimeout(r, backoffMs))
        backoffMs = Math.min(backoffMs * 2, 10_000)
      }
    }
  }

  stats() {
    return { received: this.received, lastEventAt: this.lastEventAt || null, listeners: this.listeners.size, droppedListeners: this.droppedListeners }
  }
}
