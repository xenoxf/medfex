import { createLogger, errorMessage } from "./logger"

const transportLog = createLogger("transport")

export interface ApiRequestOptions { method?: string; body?: unknown; timeoutMs?: number }

declare global {
  interface Window { __TAURI__?: unknown; __TAURI_INTERNALS__?: unknown }
}

export function inTauri(): boolean {
  return typeof window !== "undefined" && ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
}

export const BACKEND_IPC_UNAVAILABLE = "No pude conectar con el backend. En escritorio se arranca con la app; en web arranca el backend con `pnpm run backend:dev` (MVP sin token: MEDFEX_AUTH=none y sin VITE_MEDFEX_TOKEN; con token: el mismo en ambos lados) y VITE_MEDFEX_API_URL si no está en 127.0.0.1:47631."

export function medfexApiBaseUrl(): string {
  const raw = ((import.meta.env.VITE_MEDFEX_API_URL as string | undefined) ?? "").trim()
  return (raw ? raw : "http://127.0.0.1:47631").replace(/\/+$/, "")
}

export function medfexApiToken(): string {
  return ((import.meta.env.VITE_MEDFEX_TOKEN as string | undefined) ?? "").trim()
}

async function httpRequest<T>(path: string, options: ApiRequestOptions): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase()
  const url = `${medfexApiBaseUrl()}${path}`
  const token = medfexApiToken()
  const headers: Record<string, string> = {}
  if (token) headers.authorization = `Bearer ${token}`
  if (options.body !== undefined && options.body !== null) headers["content-type"] = "application/json"
  const controller = new AbortController()
  const timer = options.timeoutMs ? setTimeout(() => controller.abort(), options.timeoutMs) : null
  try {
    const res = await fetch(url, {
      method,
      headers,
      body: options.body !== undefined && options.body !== null && method !== "GET" && method !== "DELETE" ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    })
    const text = await res.text()
    let parsed: unknown = null
    if (text) {
      try { parsed = JSON.parse(text) } catch { parsed = null }
    }
    if (!res.ok) {
      const message = parsed && typeof parsed === "object" && "error" in parsed && parsed.error && typeof parsed.error === "object" && "message" in parsed.error ? String((parsed.error as { message: unknown }).message) : text || res.statusText
      throw new Error(`Backend HTTP: ${method} ${path} -> ${res.status} ${message}`)
    }
    transportLog.info(`<- ${method} ${path} OK (${res.status}ms HTTP)`, { transport: "http" })
    return (parsed ?? undefined) as T
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error(options.timeoutMs ? `La petición HTTP ${method} ${path} tardó más de ${Math.round(options.timeoutMs / 1000)}s, puede que el backend esté ocupado o colgado` : BACKEND_IPC_UNAVAILABLE)
    }
    if (err instanceof Error && err.message.startsWith("Backend HTTP:")) throw err
    transportLog.error(`<- ${method} ${path} FALLÓ (HTTP)`, errorMessage(err))
    throw new Error(`${BACKEND_IPC_UNAVAILABLE} (${errorMessage(err)})`)
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase()
  const startedAt = performance.now()
  transportLog.debug(`-> ${method} ${path}`, { transport: "tauri-ipc" })
  if (!inTauri()) {
    transportLog.debug(`-> ${method} ${path}`, { transport: "http" })
    return httpRequest<T>(path, options)
  }
  const { invoke } = await import("@tauri-apps/api/core")
  try {
    const call = invoke<T>("api_request", { method, path, body: options.body ?? null })
    const out = options.timeoutMs
      ? await Promise.race([
          call,
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`La petición IPC ${method} ${path} tardó más de ${Math.round(options.timeoutMs! / 1000)}s, puede que el backend esté ocupado o colgado`)), options.timeoutMs)),
        ])
      : await call
    transportLog.info(`<- ${method} ${path} OK (${Math.round(performance.now() - startedAt)}ms)`, { transport: "tauri-ipc" })
    return out
  } catch (err) {
    transportLog.error(`<- ${method} ${path} FALLÓ (${Math.round(performance.now() - startedAt)}ms)`, errorMessage(err))
    throw new Error(typeof err === "string" ? err : `Backend IPC: ${method} ${path} falló`)
  }
}

export const api = {
  get: <T>(path: string, options?: { timeoutMs?: number }) => apiRequest<T>(path, { method: "GET", timeoutMs: options?.timeoutMs }),
  post: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: "POST", body }),
  patch: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: "PATCH", body }),
  delete: <T>(path: string) => apiRequest<T>(path, { method: "DELETE" }),
}
