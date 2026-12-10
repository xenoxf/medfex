import { existsSync, readFileSync, renameSync } from "node:fs"
import { createLogger } from "./logger.js"

const jsonStoreLog = createLogger("json-store")

export function backupCorruptFile(path: string): string | null {
  try {
    const dest = `${path}.corrupt-${Date.now()}`
    renameSync(path, dest)
    jsonStoreLog.warn(`archivo corrupto respaldado en ${dest}`)
    return dest
  } catch {
    return null
  }
}

export function readJsonArray<T>(path: string): T[] {
  if (!existsSync(path)) return []
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown
    if (!Array.isArray(parsed)) {
      backupCorruptFile(path)
      return []
    }
    return parsed as T[]
  } catch {
    backupCorruptFile(path)
    return []
  }
}
