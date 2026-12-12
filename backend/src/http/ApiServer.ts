import { timingSafeEqual } from "node:crypto"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import type { BackendConfig } from "../types/config.js"
import { badRequest, payloadTooLarge, toAppError, toJsonSafe } from "../services/errors.js"
import type { EventService } from "../services/opencode/EventService.js"
import { RequestDispatcher, type Route } from "../transport/RequestDispatcher.js"
import { MAX_BODY_BYTES, megabytesOf } from "../transport/limits.js"
import { createLogger, errorMessage } from "../services/logger.js"

const httpLog = createLogger("http")

export type { Route, RouteContext, RouteHandler } from "../transport/RequestDispatcher.js"

export interface ApiServerOptions { maxBodyBytes?: number }

export class ApiServer {
  private server: Server | null = null
  private sseClients = new Set<ServerResponse>()
  private readonly dispatcher: RequestDispatcher

  constructor(
    private readonly config: BackendConfig,
    routes: Route[],
    private readonly events: EventService,
    options: ApiServerOptions = {},
  ) {
    this.dispatcher = new RequestDispatcher(config, routes)
    this.maxBodyBytes = options.maxBodyBytes ?? MAX_BODY_BYTES
  }

  private readonly maxBodyBytes: number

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
    this.server.on("error", (err) => httpLog.error("error del servidor HTTP tras arrancar (sigo en pie si el socket aguanta)", err))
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

  private corsHeaders(req: IncomingMessage): Record<string, string> {
    const origin = req.headers.origin ?? ""
    if (origin === "https://medfex.vercel.app" || this.config.auth === "none" || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) || (this.config.corsOrigins ?? []).includes(origin.replace(/\/+$/, ""))) {
      return {
        "access-control-allow-origin": origin || "*",
        "access-control-allow-headers": "authorization, content-type",
        "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
      }
    }
    return {}
  }

  private sendJson(req: IncomingMessage, res: ServerResponse, status: number, payload: unknown): void {
    if (res.writableEnded || res.destroyed) {
      httpLog.debug(`respuesta omitida para ${req.method ?? "?"} ${req.url ?? "?"}: el cliente ya se había ido`)
      return
    }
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
    let tooLarge = false
    for await (const chunk of req) {
      size += (chunk as Buffer).length
      if (size > this.maxBodyBytes) tooLarge = true
      if (!tooLarge) chunks.push(chunk as Buffer)
    }
    if (tooLarge) throw payloadTooLarge(`Body demasiado grande (máx ${megabytesOf(this.maxBodyBytes)} MB): reduce los archivos adjuntos o adjúntalos por separado`)
    if (size === 0) return {}
    const text = Buffer.concat(chunks).toString("utf8")
    try {
      return JSON.parse(text)
    } catch {
      throw badRequest("Body no es JSON válido")
    }
  }

  private tokenMatches(candidate: string, expected: string): boolean {
    const received = Buffer.from(candidate, "utf8")
    const wanted = Buffer.from(expected, "utf8")
    return received.length === wanted.length && timingSafeEqual(received, wanted)
  }

  private authorized(req: IncomingMessage, pathname: string, searchParams: URLSearchParams): boolean {
    if (this.config.auth === "none") return true
    const header = req.headers.authorization ?? ""
    if (header.startsWith("Bearer ") && this.tokenMatches(header.slice(7), this.config.token)) return true
    if (pathname === "/api/events") {
      const queryToken = searchParams.get("token")
      if (queryToken && this.tokenMatches(queryToken, this.config.token)) return true
    }
    return false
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
      if ((req.method === "GET" || req.method === "HEAD") && (pathname === "/health" || pathname === "/")) {
        const { status, payload } = await this.dispatcher.dispatch({ method: "GET", path: "/health" })
        if (req.method === "HEAD") {
          const body = JSON.stringify(payload)
          res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(body), ...this.corsHeaders(req) })
          res.end()
          return
        }
        return this.sendJson(req, res, status, payload)
      }
      if (!this.authorized(req, pathname, url.searchParams)) {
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

  private handleEvents(_req: IncomingMessage, res: ServerResponse): void {
    httpLog.info("cliente SSE conectado a /api/events")
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
      ...this.corsHeaders(_req),
    })
    let cleanedUp = false
    const cleanup = () => {
      if (cleanedUp) return
      cleanedUp = true
      httpLog.info(`cliente SSE desconectado de /api/events (${this.sseClients.size} quedan)`)
      clearInterval(heartbeat)
      off()
      this.sseClients.delete(res)
    }
    const safeWrite = (chunk: string) => {
      try {
        res.write(chunk)
      } catch (err) {
        httpLog.warn("escritura SSE a un cliente ido; cierro su suscripción", errorMessage(err))
        cleanup()
      }
    }
    const off = this.events.on((event) => {
      safeWrite(`data: ${JSON.stringify(event)}\n\n`)
    })
    this.sseClients.add(res)
    const heartbeat = setInterval(() => safeWrite(": heartbeat\n\n"), 25_000)
    _req.on("close", cleanup)
    res.on("error", cleanup)
    safeWrite(`data: ${JSON.stringify({ type: "backend.connected", receivedAt: Date.now(), event: null })}\n\n`)
  }
}
