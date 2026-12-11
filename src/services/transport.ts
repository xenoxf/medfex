import { createLogger, errorMessage } from "./logger"

const transportLog = createLogger("transport")

export interface ApiRequestOptions { method?: string; body?: unknown; timeoutMs?: number }

declare global {
  interface Window { __TAURI__?: unknown; __TAURI_INTERNALS__?: unknown }
}

export function inTauri(): boolean {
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
      const call = invoke<T>("api_request", { method, path, body: options.body ?? null })
      const out = options.timeoutMs
        ? await Promise.race([
            call,
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`La petición ${method} ${path} tardó más de ${Math.round(options.timeoutMs! / 1000)}s, puede que el backend esté ocupado o colgado`)), options.timeoutMs)),
          ])
        : await call
      transportLog.info(`<- ${method} ${path} OK (${Math.round(performance.now() - startedAt)}ms)`, { transport: transportKind })
      return out
    } catch (err) {
      transportLog.error(`<- ${method} ${path} FALLÓ (${Math.round(performance.now() - startedAt)}ms)`, errorMessage(err))
      throw new Error(typeof err === "string" ? err : `Backend: ${method} ${path} falló`)
    }
  }
  if (!import.meta.env.DEV) {
    transportLog.error(`<- ${method} ${path} sin Tauri y sin servidor de desarrollo`)
    throw new Error("La interfaz necesita Tauri (invoke al worker interno) o el servidor de desarrollo de Vite.")
  }
  let res: Response
  try {
    res = await fetch(path, {
      method,
      headers: { "content-type": "application/json" },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: options.timeoutMs ? AbortSignal.timeout(options.timeoutMs) : undefined,
    })
  } catch (err) {
    transportLog.error(`<- ${method} ${path} FALLÓ (${Math.round(performance.now() - startedAt)}ms)`, errorMessage(err))
    if ((err as { name?: string })?.name === "TimeoutError") throw new Error(`La petición ${method} ${path} tardó demasiado; puede que el backend esté ocupado o colgado`)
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
  get: <T>(path: string, options?: { timeoutMs?: number }) => apiRequest<T>(path, { method: "GET", timeoutMs: options?.timeoutMs }),
  post: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: "POST", body }),
  patch: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: "PATCH", body }),
  delete: <T>(path: string) => apiRequest<T>(path, { method: "DELETE" }),
}
