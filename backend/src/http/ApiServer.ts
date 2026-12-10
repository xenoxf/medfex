import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import type { BackendConfig } from "../types/config.js"
import { badRequest, toAppError, toJsonSafe } from "../services/errors.js"
import type { EventService } from "../services/opencode/EventService.js"
import { RequestDispatcher, type Route } from "../transport/RequestDispatcher.js"
import { createLogger, errorMessage } from "../services/logger.js"

const httpLog = createLogger("http")

export type { Route, RouteContext, RouteHandler } from "../transport/RequestDispatcher.js"

const MAX_BODY_BYTES = 32 * 1024 * 1024

/**
 * Servidor HTTP de DESARROLLO (opt-in): solo cuando el backend se lanza a mano
 * en una terminal (`MEDFEX_TRANSPORT=http`, p. ej. npm run backend:dev) o en
 * tests/smoke. La app empaquetada NO usa HTTP: Rust habla con el worker por
 * tuberías IPC (transport/IpcServer.ts), sin puerto ni token.
 *
 * Sigue exigiendo Bearer y sirve SSE en /api/events, porque aquí el "cliente"
 * es un navegador/scripts locales y no una tubería de confianza.
 */
export class ApiServer {
  private server: Server | null = null
  private sseClients = new Set<ServerResponse>()
  private readonly dispatcher: RequestDispatcher

  constructor(
    private readonly config: BackendConfig,
    routes: Route[],
    private readonly events: EventService,
  ) {
    this.dispatcher = new RequestDispatcher(config, routes)
  }

  get url(): string {
    return `http://${this.config.host}:${this.config.port}`
  }

  async start(): Promise<void> {
    httpLog.info(`levantando servidor HTTP de desarrollo en ${this.url}`)
    this.server = createServer((req, res) => void this.handle(req, res))
    await new Promise<void>((resolve, reject) => {
      this.server!.once("error", reject)
      this.server!.listen(this.config.port, this.config.host, resolve)
    })
    httpLog.info(`servidor HTTP escuchando en ${this.url} (Bearer obligatorio, SSE en /api/events)`)
  }

  async stop(): Promise<void> {
    httpLog.info(`cerrando servidor HTTP (${this.sseClients.size} clientes SSE conectados)`)
    for (const res of this.sseClients) res.end()
    this.sseClients.clear()
    if (this.server) await new Promise<void>((r) => this.server!.close(() => r()))
    this.server = null
    httpLog.info("servidor HTTP cerrado")
  }

  /** CORS solo para orígenes loopback de desarrollo (vite en el navegador); el token sigue siendo obligatorio. */
  private corsHeaders(req: IncomingMessage): Record<string, string> {
    const origin = req.headers.origin ?? ""
    if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      return {
        "access-control-allow-origin": origin,
        "access-control-allow-headers": "authorization, content-type",
        "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
      }
    }
    return {}
  }

  private sendJson(req: IncomingMessage, res: ServerResponse, status: number, payload: unknown): void {
    const body = JSON.stringify(toJsonSafe(payload))
    if (status >= 500) httpLog.error(`<- ${req.method ?? "?"} ${req.url ?? "?"} -> ${status}`)
    else if (status >= 400) httpLog.warn(`<- ${req.method ?? "?"} ${req.url ?? "?"} -> ${status}`)
    else httpLog.debug(`<- ${req.method ?? "?"} ${req.url ?? "?"} -> ${status}`)
    res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(body), ...this.corsHeaders(req) })
    res.end(body)
  }

  private async readBody(req: IncomingMessage): Promise<any> {
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of req) {
      size += (chunk as Buffer).length
      if (size > MAX_BODY_BYTES) throw badRequest("Body demasiado grande (máx 32MB)")
      chunks.push(chunk as Buffer)
    }
    if (size === 0) return {}
    const text = Buffer.concat(chunks).toString("utf8")
    try {
      return JSON.parse(text)
    } catch {
      throw badRequest("Body no es JSON válido")
    }
  }

  private authorized(req: IncomingMessage): boolean {
    const header = req.headers.authorization ?? ""
    return header === `Bearer ${this.config.token}`
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost")
    const pathname = url.pathname
    httpLog.debug(`-> ${req.method ?? "?"} ${pathname}`)
    try {
      if (req.method === "OPTIONS") {
        res.writeHead(204, this.corsHeaders(req))
        res.end()
        return
      }
      if (req.method === "GET" && pathname === "/health") {
        const { status, payload } = await this.dispatcher.dispatch({ method: "GET", path: "/health" })
        return this.sendJson(req, res, status, payload)
      }
      if (!this.authorized(req)) {
        httpLog.warn(`rechazada petición sin token válido: ${req.method ?? "?"} ${pathname}`)
        return this.sendJson(req, res, 401, { error: { code: "UNAUTHORIZED", message: "Token inválido" } })
      }
      if (req.method === "GET" && pathname === "/api/events") return this.handleEvents(req, res)

      const method = req.method ?? "GET"
      const body = method === "GET" || method === "DELETE" ? {} : await this.readBody(req)
      const { status, payload } = await this.dispatcher.dispatch({ method, path: url.pathname + url.search, body })
      return this.sendJson(req, res, status, payload)
    } catch (err) {
      const e = toAppError(err)
      if (e.code !== "BAD_REQUEST") httpLog.error(`${req.method ?? "?"} ${pathname} falló: ${errorMessage(err)}`, err)
      else httpLog.warn(`${req.method ?? "?"} ${pathname} petición inválida: ${e.message}`)
      return this.sendJson(req, res, e.status, { error: { code: e.code, message: e.message } })
    }
  }

  /** SSE (solo dev HTTP): el consumidor re-emite cada evento a sus clientes. En la app empaquetada esto va por frames IPC `{event}`. */
  private handleEvents(_req: IncomingMessage, res: ServerResponse): void {
    httpLog.info("cliente SSE conectado a /api/events")
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
      ...this.corsHeaders(_req),
    })
    const off = this.events.on((event) => {
      res.write(`data: ${JSON.stringify(event)}\n\n`)
    })
    this.sseClients.add(res)
    const heartbeat = setInterval(() => res.write(": heartbeat\n\n"), 25_000)
    const cleanup = () => {
      httpLog.info(`cliente SSE desconectado de /api/events (${this.sseClients.size} quedan)`)
      clearInterval(heartbeat)
      off()
      this.sseClients.delete(res)
    }
    _req.on("close", cleanup)
    res.write(`data: ${JSON.stringify({ type: "backend.connected", receivedAt: Date.now(), event: null })}\n\n`)
  }
}
