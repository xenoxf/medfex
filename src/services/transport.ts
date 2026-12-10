/**
 * Transporte único frontend <-> backend.
 * En Tauri: invoke("api_request") -> Rust -> HTTP loopback al sidecar (con token, webview nunca lo ve).
 * En navegador dev (vite sin Tauri): fetch directo si defines VITE_MEDFEX_BACKEND_URL/TOKEN.
 */
export interface ApiRequestOptions { method?: string; body?: unknown }

declare global {
  interface Window { __TAURI__?: unknown; __TAURI_INTERNALS__?: unknown }
}

function inTauri(): boolean {
  return typeof window !== "undefined" && ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase()
  if (inTauri()) {
    const { invoke } = await import("@tauri-apps/api/core")
    try {
      return await invoke<T>("api_request", { method, path, body: options.body ?? null })
    } catch (err) {
      throw new Error(typeof err === "string" ? err : `Backend: ${method} ${path} falló`)
    }
  }
  const base = import.meta.env.VITE_MEDFEX_BACKEND_URL as string | undefined
  const token = import.meta.env.VITE_MEDFEX_BACKEND_TOKEN as string | undefined
  if (!base) throw new Error("Fuera de Tauri: define VITE_MEDFEX_BACKEND_URL (y VITE_MEDFEX_BACKEND_TOKEN) o ejecuta la app con Tauri.")
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: options.body ? JSON.stringify(options.body) : undefined,
  })
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } }
  if (!res.ok) throw new Error(json.error?.message ?? `${method} ${path} -> ${res.status}`)
  return json as T
}

export const api = {
  get: <T>(path: string) => apiRequest<T>(path, { method: "GET" }),
  post: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: "POST", body }),
  patch: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: "PATCH", body }),
  delete: <T>(path: string) => apiRequest<T>(path, { method: "DELETE" }),
}
