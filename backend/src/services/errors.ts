export class AppError extends Error {
  readonly code: string
  readonly status: number
  readonly cause?: unknown

  constructor(code: string, status: number, message: string, cause?: unknown) {
    super(message)
    this.name = "AppError"
    this.code = code
    this.status = status
    this.cause = cause
  }
}

export const notFound = (what: string) => new AppError("NOT_FOUND", 404, `${what} no encontrado`)
export const badRequest = (message: string) => new AppError("BAD_REQUEST", 400, message)
export const payloadTooLarge = (message: string) => new AppError("PAYLOAD_TOO_LARGE", 413, message)
export const notReady = (message = "El host de OpenCode todavía no está listo") =>
  new AppError("NOT_READY", 503, message)

export function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw badRequest(`${field} es obligatorio`)
  return value
}

export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err
  const anyErr = err as { name?: string; message?: string; status?: number; code?: string }
  const status = typeof anyErr?.status === "number" && anyErr.status >= 400 && anyErr.status < 600 ? anyErr.status : 500
  if (status >= 500) return new AppError("INTERNAL_ERROR", status, "Error interno del servidor", err)
  return new AppError(anyErr?.code ?? "INTERNAL_ERROR", status, anyErr?.message ?? "Error interno", err)
}

function toJsonSafeInner(value: unknown, seen: WeakSet<object>): unknown {
  if (value instanceof Uint8Array) return { base64: Buffer.from(value).toString("base64"), byteLength: value.byteLength }
  if (value instanceof Error) return { name: value.name, message: value.message }
  if (value instanceof Date) return value.toISOString()
  if (typeof value === "bigint") return value.toString()
  if (typeof value === "function" || typeof value === "symbol") return undefined
  if (Array.isArray(value)) {
    if (seen.has(value)) return "[Circular]"
    seen.add(value)
    const out = value.map((v) => toJsonSafeInner(v, seen))
    seen.delete(value)
    return out
  }
  if (value && typeof value === "object") {
    if (seen.has(value)) return "[Circular]"
    seen.add(value)
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = toJsonSafeInner(v, seen)
    seen.delete(value)
    return out
  }
  return value
}

export function toJsonSafe(value: unknown): unknown {
  return toJsonSafeInner(value, new WeakSet())
}
