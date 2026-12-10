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
export const notReady = (message = "El host de OpenCode todavía no está listo") =>
  new AppError("NOT_READY", 503, message)

export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err
  const anyErr = err as { name?: string; message?: string; status?: number; code?: string }
  const status = typeof anyErr?.status === "number" && anyErr.status >= 400 && anyErr.status < 600 ? anyErr.status : 500
  return new AppError(anyErr?.code ?? "INTERNAL_ERROR", status, anyErr?.message ?? "Error interno", err)
}

/** Serializa cualquier valor del SDK a JSON seguro (Uint8Array -> base64, errores -> {message}). */
export function toJsonSafe(value: unknown): unknown {
  if (value instanceof Uint8Array) return { base64: Buffer.from(value).toString("base64"), byteLength: value.byteLength }
  if (value instanceof Error) return { name: value.name, message: value.message }
  if (Array.isArray(value)) return value.map(toJsonSafe)
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = toJsonSafe(v)
    return out
  }
  return value
}
