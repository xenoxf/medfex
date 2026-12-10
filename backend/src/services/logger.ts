export type LogLevel = "debug" | "info" | "warn" | "error"

const LEVELS: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 }
const configuredLevel = (process.env.MEDFEX_LOG_LEVEL ?? "").toLowerCase()
const MIN_LEVEL: LogLevel = configuredLevel in LEVELS ? (configuredLevel as LogLevel) : "info"

export function errorMessage(err: unknown, fallback = "Error desconocido"): string {
  if (err instanceof Error && err.message) return err.message
  if (typeof err === "string" && err) return err
  return fallback
}

function formatArg(arg: unknown): string {
  if (arg instanceof Error) return arg.stack ?? arg.message
  if (typeof arg === "string") return arg
  if (typeof arg === "bigint") return arg.toString()
  try {
    return JSON.stringify(arg) ?? String(arg)
  } catch {
    return String(arg)
  }
}

function emit(level: LogLevel, scope: string, message: string, args: unknown[]): void {
  if (LEVELS[level] < LEVELS[MIN_LEVEL]) return
  const extra = args.map(formatArg).join(" ")
  const line = `${new Date().toISOString()} [backend:${scope}] ${level.toUpperCase()} ${message}${extra ? ` ${extra}` : ""}\n`
  try {
    process.stderr.write(line)
  } catch {
    return
  }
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

export const log = createLogger("backend")
