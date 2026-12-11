import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { createLogger, errorMessage } from "./logger.js"

const jsonStoreLog = createLogger("json-store")

let tmpCounter = 0

export function writeFileAtomicSync(path: string, data: string | Buffer, options: { mode?: number } = {}): void {
  const dir = dirname(path)
  mkdirSync(dir, { recursive: true })
  tmpCounter++
  const tmp = join(dir, `.${basename(path)}.tmp-${process.pid}-${tmpCounter}`)
  try {
    if (options.mode !== undefined) writeFileSync(tmp, data, { mode: options.mode })
    else writeFileSync(tmp, data, "utf8")
    renameSync(tmp, path)
  } catch (err) {
    try {
      unlinkSync(tmp)
    } catch (cleanupErr) {
      jsonStoreLog.debug(`no se pudo limpiar el temporal ${tmp} tras un fallo de escritura`, errorMessage(cleanupErr))
    }
    jsonStoreLog.error(`no se pudo escribir ${path} de forma atómica`, errorMessage(err))
    throw err
  }
}

export function backupCorruptFile(path: string): string | null {
  try {
    const dest = `${path}.corrupt-${Date.now()}`
    renameSync(path, dest)
    jsonStoreLog.warn(`archivo corrupto respaldado en ${dest}`)
    return dest
  } catch (err) {
    jsonStoreLog.error(`no se pudo respaldar el archivo corrupto ${path}`, errorMessage(err))
    return null
  }
}

function isEnoent(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === "ENOENT"
}

export function readJsonArray<T>(path: string): T[] {
  if (!existsSync(path)) return []
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown
    if (!Array.isArray(parsed)) {
      jsonStoreLog.warn(`se esperaba un array JSON en ${path}; respaldo el archivo y sigo con lista vacía`)
      backupCorruptFile(path)
      return []
    }
    return parsed as T[]
  } catch (err) {
    if (isEnoent(err)) return []
    jsonStoreLog.warn(`no se pudo leer ${path} como JSON; respaldo el archivo y sigo con lista vacía`, errorMessage(err))
    backupCorruptFile(path)
    return []
  }
}

export function readJsonRecord<T>(path: string): Record<string, T> {
  if (!existsSync(path)) return {}
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      jsonStoreLog.warn(`se esperaba un objeto JSON en ${path}; respaldo el archivo y sigo con registro vacío`)
      backupCorruptFile(path)
      return {}
    }
    return parsed as Record<string, T>
  } catch (err) {
    if (isEnoent(err)) return {}
    jsonStoreLog.warn(`no se pudo leer ${path} como JSON; respaldo el archivo y sigo con registro vacío`, errorMessage(err))
    backupCorruptFile(path)
    return {}
  }
}

export function readJsonValue<T>(path: string): T | null {
  if (!existsSync(path)) return null
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T
  } catch (err) {
    if (isEnoent(err)) return null
    jsonStoreLog.warn(`no se pudo leer ${path} como JSON; respaldo el archivo`, errorMessage(err))
    backupCorruptFile(path)
    return null
  }
}
