import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { AuditEntry } from "../../types/promotion.js"
import { createLogger, errorMessage } from "../logger.js"

const auditLog = createLogger("audit")

export class AuditService {
  private readonly path: string

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true })
    this.path = join(dataDir, "audit.jsonl")
  }

  record(entry: Omit<AuditEntry, "ts"> & { ts?: number }): AuditEntry {
    const full: AuditEntry = { ...entry, ts: entry.ts ?? Date.now() }
    try {
      appendFileSync(this.path, JSON.stringify(full) + "\n", "utf8")
    } catch (err) {
      auditLog.error(`no se pudo escribir la auditoría (${full.action} campaña=${full.campaignID ?? "-"}); sigo sin tumbar la operación principal`, errorMessage(err))
      return full
    }
    auditLog.debug(`audit ${full.action} campaña=${full.campaignID ?? "-"} sesión=${full.sessionID ?? "-"}`)
    return full
  }

  list(filter: { campaignID?: string; limit?: number } = {}): AuditEntry[] {
    if (!existsSync(this.path)) return []
    const limit = filter.limit ?? 200
    if (!(limit > 0)) return []
    const lines = readFileSync(this.path, "utf8").trim().split("\n").filter(Boolean)
    const all: AuditEntry[] = []
    for (const line of lines) {
      try {
        all.push(JSON.parse(line) as AuditEntry)
      } catch {
        auditLog.warn("línea de auditoría corrupta ignorada")
      }
    }
    const filtered = filter.campaignID ? all.filter((e) => e.campaignID === filter.campaignID) : all
    return filtered.slice(-limit)
  }
}
