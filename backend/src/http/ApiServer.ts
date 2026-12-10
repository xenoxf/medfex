import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import type { BackendConfig } from "../types/config.js"
import { AppError, badRequest, toAppError, toJsonSafe } from "../services/errors.js"
import type { EventService } from "../services/opencode/EventService.js"

export interface RouteContext {
  params: Record<string, string>
  query: URLSearchParams
  body: any
  config: BackendConfig
}

export type RouteHandler = (ctx: RouteContext) => Promise<unknown> | unknown
export interface Route { method: string; pattern: string; handler: RouteHandler }

const MAX_BODY_BYTES = 32 * 1024 * 1024

function match(pattern: string, pathname: string): Record<string, string> | null {
  const pSegs = pattern.split("/").filter(Boolean)
  const aSegs = pathname.split("/").filter(Boolean)
  if (pSegs.length !== aSegs.length) return null
  const params: Record<string, string> = {}
  for (let i = 0; i < pSegs.length; i++) {
    const p = pSegs[i]!
    if (p.startsWith(":")) params[p.slice(1)] = decodeURIComponent(aSegs[i]!)
    else if (p !== aSegs[i]) return null
  }
  return params
}

export class ApiServer {
  private server: Server | null = null
  private sseClients = new Set<ServerResponse>()

  constructor(
    private readonly config: BackendConfig,
    private readonly routes: Route[],
    private readonly events: EventService,
  ) {}

  get url(): string {
    return `http://${this.config.host}:${this.config.port}`
  }

  async start(): Promise<void> {
    this.server = createServer((req, res) => void this.handle(req, res))
    await new Promise<void>((resolve, reject) => {
      this.server!.once("error", reject)
      this.server!.listen(this.config.port, this.config.host, resolve)
    })
  }

  async stop(): Promise<void> {
    for (const res of this.sseClients) res.end()
    this.sseClients.clear()
    if (this.server) await new Promise<void>((r) => this.server!.close(() => r()))
    this.server = null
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
    try {
      if (req.method === "OPTIONS") {
        res.writeHead(204, this.corsHeaders(req))
        res.end()
        return
      }
      if (req.method === "GET" && pathname === "/health") {
        return this.sendJson(req, res, 200, { ok: true, service: "medfex-backend", version: "0.1.0" })
      }
      if (!this.authorized(req)) {
        return this.sendJson(req, res, 401, { error: { code: "UNAUTHORIZED", message: "Token inválido" } })
      }
      if (req.method === "GET" && pathname === "/api/events") return this.handleEvents(req, res)

      const method = req.method ?? "GET"
      for (const route of this.routes) {
        if (route.method !== method) continue
        const params = match(route.pattern, pathname)
        if (!params) continue
        const body = method === "GET" || method === "DELETE" ? {} : await this.readBody(req)
        const out = await route.handler({ params, query: url.searchParams, body, config: this.config })
        return this.sendJson(req, res, 200, out === undefined ? { ok: true } : out)
      }
      return this.sendJson(req, res, 404, { error: { code: "NOT_FOUND", message: `Ruta no encontrada: ${method} ${pathname}` } })
    } catch (err) {
      const e = toAppError(err)
      if (!(err instanceof AppError)) console.error("[api]", e.message)
      return this.sendJson(req, res, e.status, { error: { code: e.code, message: e.message } })
    }
  }

  /** SSE: el proceso Rust (Tauri) lo consume con header de auth y re-emite como eventos Tauri a la webview. */
  private handleEvents(_req: IncomingMessage, res: ServerResponse): void {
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
      clearInterval(heartbeat)
      off()
      this.sseClients.delete(res)
    }
    _req.on("close", cleanup)
    res.write(`data: ${JSON.stringify({ type: "backend.connected", receivedAt: Date.now(), event: null })}\n\n`)
  }
}
