import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { AuditEntry } from "../../types/promotion.js"
import { createLogger } from "../logger.js"

const auditLog = createLogger("audit")

/** Auditoría append-only (JSONL). Registra campañas, aprobaciones y permisos: nada de publicar "en silencio". */
export class AuditService {
  private readonly path: string

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true })
    this.path = join(dataDir, "audit.jsonl")
  }

  record(entry: Omit<AuditEntry, "ts"> & { ts?: number }): AuditEntry {
    const full: AuditEntry = { ...entry, ts: entry.ts ?? Date.now() }
    appendFileSync(this.path, JSON.stringify(full) + "\n", "utf8")
    auditLog.debug(`audit ${full.action} campaña=${full.campaignID ?? "-"} sesión=${full.sessionID ?? "-"}`)
    return full
  }

  list(filter: { campaignID?: string; limit?: number } = {}): AuditEntry[] {
    if (!existsSync(this.path)) return []
    const lines = readFileSync(this.path, "utf8").trim().split("\n").filter(Boolean)
    const all = lines.map((l) => JSON.parse(l) as AuditEntry)
    const filtered = filter.campaignID ? all.filter((e) => e.campaignID === filter.campaignID) : all
    return filtered.slice(-(filter.limit ?? 200))
  }
}
