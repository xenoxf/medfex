import { createLogger, errorMessage } from "./logger"

const transportLog = createLogger("transport")

export interface ApiRequestOptions { method?: string; body?: unknown; timeoutMs?: number }

declare global {
  interface Window { __TAURI__?: unknown; __TAURI_INTERNALS__?: unknown }
}

export function inTauri(): boolean {
  return typeof window !== "undefined" && ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
}

export const BACKEND_IPC_UNAVAILABLE = "Medfex solo funciona dentro de la app de escritorio: el backend es un proceso hijo de Tauri/Rust y se le habla por IPC (invoke api_request), sin HTTP ni puerto. Arranca la app con `pnpm tauri dev` (o la app instalada), no con Vite solo en el navegador."

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase()
  const startedAt = performance.now()
  transportLog.debug(`-> ${method} ${path}`, { transport: "tauri-ipc" })
  if (!inTauri()) {
    transportLog.error(`<- ${method} ${path} sin Tauri: no hay backend HTTP al que llamar`)
    throw new Error(BACKEND_IPC_UNAVAILABLE)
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
