import type { BackendConfig } from "../types/config.js"
import { AppError, toAppError, toJsonSafe } from "../services/errors.js"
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
  /** Path con query string opcional, p. ej. `/api/sessions?limit=5`. */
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
    if (p.startsWith(":")) params[p.slice(1)] = decodeURIComponent(aSegs[i]!)
    else if (p !== aSegs[i]) return null
  }
  return params
}

/**
 * Despachador agnóstico de transporte: la MISMA lógica de rutas sirve para
 * IPC por stdio (camino de la app empaquetada: sin red, sin puerto, sin token)
 * y para el servidor HTTP de desarrollo (opt-in, ver http/ApiServer.ts).
 *
 * No hace autenticación: en IPC la confianza es la tubería (quien escribe en
 * stdin es el proceso padre Rust); el HTTP de dev sí exige Bearer antes de
 * delegar aquí.
 */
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
      for (const route of this.routes) {
        if (route.method !== method) continue
        const params = match(route.pattern, pathname)
        if (!params) continue
        const body = method === "GET" || method === "DELETE" ? {} : (req.body ?? {})
        const out = await route.handler({ params, query: url.searchParams, body, config: this.config })
        dispatchLog.info(`<- ${method} ${pathname} 200 (${Date.now() - startedAt}ms) ruta=${route.pattern}`)
        return { status: 200, payload: toJsonSafe(out === undefined ? { ok: true } : out) }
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
