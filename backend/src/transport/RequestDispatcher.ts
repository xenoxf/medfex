import type { BackendConfig } from "../types/config.js"
import { AppError, badRequest, toAppError, toJsonSafe } from "../services/errors.js"
import { createLogger } from "../services/logger.js"

const dispatchLog = createLogger("dispatch")

export interface RouteContext {
  params: Record<string, string>
  query: URLSearchParams
  body: any
  config: BackendConfig
}

export type RouteHandler = (ctx: RouteContext) => Promise<unknown> | unknown
export interface Route { method: string; pattern: string; handler: RouteHandler }

export interface DispatchRequest {
  method: string

  path: string
  body?: unknown
}

export interface DispatchResult {
  status: number
  payload: unknown
}

function match(pattern: string, pathname: string): Record<string, string> | null {
  const pSegs = pattern.split("/").filter(Boolean)
  const aSegs = pathname.split("/").filter(Boolean)
  if (pSegs.length !== aSegs.length) return null
  const params: Record<string, string> = {}
  for (let i = 0; i < pSegs.length; i++) {
    const p = pSegs[i]!
    if (p.startsWith(":")) {
      try {
        params[p.slice(1)] = decodeURIComponent(aSegs[i]!)
      } catch {
        throw badRequest(`Parámetro de ruta mal formado: "${aSegs[i]}"`)
      }
    } else if (p !== aSegs[i]) return null
  }
  return params
}

export class RequestDispatcher {
  constructor(
    private readonly config: BackendConfig,
    private readonly routes: Route[],
  ) {}

  async dispatch(req: DispatchRequest): Promise<DispatchResult> {
    const method = (req.method || "GET").toUpperCase()
    const url = new URL(req.path || "/", "http://ipc.local")
    const pathname = url.pathname
    const startedAt = Date.now()
    dispatchLog.debug(`-> ${method} ${pathname}`)
    try {
      if (method === "GET" && pathname === "/health") {
        dispatchLog.debug(`<- GET /health 200 (${Date.now() - startedAt}ms)`)
        return { status: 200, payload: { ok: true, service: "medfex-backend", version: "0.1.0", transport: this.config.transport ?? "ipc" } }
      }
      const allowedMethods = new Set<string>()
      for (const route of this.routes) {
        const params = match(route.pattern, pathname)
        if (!params) continue
        if (route.method !== method) {
          allowedMethods.add(route.method)
          continue
        }
        let body: unknown = method === "GET" || method === "DELETE" ? {} : req.body ?? {}
        const freeBody = route.pattern.endsWith("/api/generate/decisions")
        if (!freeBody) {
          if (method !== "GET" && method !== "DELETE" && (typeof body !== "object" || body === null || Array.isArray(body))) throw badRequest("El body debe ser un objeto JSON")
          if (typeof body !== "object" || body === null) body = {}
        }
        const out = await route.handler({ params, query: url.searchParams, body, config: this.config })
        dispatchLog.info(`<- ${method} ${pathname} 200 (${Date.now() - startedAt}ms) ruta=${route.pattern}`)
        return { status: 200, payload: toJsonSafe(out === undefined ? { ok: true } : out) }
      }
      if (allowedMethods.size > 0) {
        const allowed = [...allowedMethods].join(", ")
        dispatchLog.warn(`<- ${method} ${pathname} 405 (${Date.now() - startedAt}ms) permitidos: ${allowed}`)
        return { status: 405, payload: { error: { code: "METHOD_NOT_ALLOWED", message: `Método ${method} no permitido en ${pathname}. Permitidos: ${allowed}` } } }
      }
      dispatchLog.warn(`<- ${method} ${pathname} 404 (${Date.now() - startedAt}ms) ruta no encontrada`)
      return { status: 404, payload: { error: { code: "NOT_FOUND", message: `Ruta no encontrada: ${method} ${pathname}` } } }
    } catch (err) {
      const e = toAppError(err)
      const elapsed = Date.now() - startedAt
      if (err instanceof AppError) dispatchLog.warn(`<- ${method} ${pathname} ${e.status} (${elapsed}ms) ${e.code}: ${e.message}`)
      else dispatchLog.error(`<- ${method} ${pathname} ${e.status} (${elapsed}ms) error inesperado: ${e.message}`, err)
      return { status: e.status, payload: { error: { code: e.code, message: e.message } } }
    }
  }
}
