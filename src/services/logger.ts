export type LogLevel = "debug" | "info" | "warn" | "error"

const LEVELS: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 }
const configuredLevel = ((import.meta.env.VITE_MEDFEX_LOG_LEVEL as string | undefined) ?? "").toLowerCase()
const MIN_LEVEL: LogLevel = configuredLevel in LEVELS ? (configuredLevel as LogLevel) : "info"

export function errorMessage(err: unknown, fallback = "Error desconocido"): string {
  if (err instanceof Error && err.message) return err.message
  if (typeof err === "string" && err) return err
  return fallback
}

function emit(level: LogLevel, scope: string, message: string, args: unknown[]): void {
  if (LEVELS[level] < LEVELS[MIN_LEVEL]) return
  const line = `${new Date().toISOString()} [medfex:${scope}] ${level.toUpperCase()} ${message}`
  if (level === "error") console.error(line, ...args)
  else if (level === "warn") console.warn(line, ...args)
  else console.log(line, ...args)
}

export interface Logger {
  debug: (message: string, ...args: unknown[]) => void
  info: (message: string, ...args: unknown[]) => void
  warn: (message: string, ...args: unknown[]) => void
  error: (message: string, ...args: unknown[]) => void
}

export function createLogger(scope: string): Logger {
  return {
    debug: (message, ...args) => emit("debug", scope, message, args),
    info: (message, ...args) => emit("info", scope, message, args),
    warn: (message, ...args) => emit("warn", scope, message, args),
    error: (message, ...args) => emit("error", scope, message, args),
  }
}

export const log = createLogger("app")
