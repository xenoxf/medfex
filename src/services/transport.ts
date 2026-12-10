/**
 * Transporte único frontend <-> backend.
 * En Tauri: invoke("api_request") -> Rust -> frames IPC por tubería al worker
 * interno (sin red, sin puerto, sin token; la webview no ve nada de esto).
 * En navegador dev (vite sin Tauri): fetch directo al servidor HTTP de
 * desarrollo si defines VITE_MEDFEX_BACKEND_URL/TOKEN.
 */
import { createLogger, errorMessage } from "./logger"

const transportLog = createLogger("transport")

export interface ApiRequestOptions { method?: string; body?: unknown }

declare global {
  interface Window { __TAURI__?: unknown; __TAURI_INTERNALS__?: unknown }
}

function inTauri(): boolean {
  return typeof window !== "undefined" && ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase()
  const startedAt = performance.now()
  const transportKind = inTauri() ? "tauri-ipc" : "http-fetch"
  transportLog.debug(`-> ${method} ${path}`, { transport: transportKind })
  if (inTauri()) {
    const { invoke } = await import("@tauri-apps/api/core")
    try {
      const out = await invoke<T>("api_request", { method, path, body: options.body ?? null })
      transportLog.info(`<- ${method} ${path} OK (${Math.round(performance.now() - startedAt)}ms)`, { transport: transportKind })
      return out
    } catch (err) {
      transportLog.error(`<- ${method} ${path} FALLÓ (${Math.round(performance.now() - startedAt)}ms)`, errorMessage(err))
      throw new Error(typeof err === "string" ? err : `Backend: ${method} ${path} falló`)
    }
  }
  const base = import.meta.env.VITE_MEDFEX_BACKEND_URL as string | undefined
  const token = import.meta.env.VITE_MEDFEX_BACKEND_TOKEN as string | undefined
  if (!base) {
    transportLog.error(`<- ${method} ${path} sin backend: falta VITE_MEDFEX_BACKEND_URL y no hay Tauri`)
    throw new Error("Fuera de Tauri: define VITE_MEDFEX_BACKEND_URL (y VITE_MEDFEX_BACKEND_TOKEN) o ejecuta la app con Tauri.")
  }
  let res: Response
  try {
    res = await fetch(`${base}${path}`, {
      method,
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: options.body ? JSON.stringify(options.body) : undefined,
    })
  } catch (err) {
    transportLog.error(`<- ${method} ${path} FALLÓ (${Math.round(performance.now() - startedAt)}ms)`, errorMessage(err))
    throw err
  }
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } }
  if (!res.ok) {
    transportLog.error(`<- ${method} ${path} -> ${res.status} (${Math.round(performance.now() - startedAt)}ms)`, json.error?.message ?? "")
    throw new Error(json.error?.message ?? `${method} ${path} -> ${res.status}`)
  }
  transportLog.info(`<- ${method} ${path} -> ${res.status} (${Math.round(performance.now() - startedAt)}ms)`, { transport: transportKind })
  return json as T
}

export const api = {
  get: <T>(path: string) => apiRequest<T>(path, { method: "GET" }),
  post: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: "POST", body }),
  patch: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: "PATCH", body }),
  delete: <T>(path: string) => apiRequest<T>(path, { method: "DELETE" }),
}
