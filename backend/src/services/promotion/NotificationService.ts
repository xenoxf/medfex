import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { randomUUID } from "node:crypto"
import type { AppNotification } from "../../types/promotion.js"
import { createLogger } from "../logger.js"

const notificationLog = createLogger("notifications")

/**
 * Notificaciones persistentes de la app (parte diario de la autonomía):
 * el scheduler y los bloqueos crean avisos; la UI los lista y marca leídos.
 * (El toast en vivo llegará por eventos Tauri cuando exista UI.)
 */
export class NotificationService {
  private readonly path: string

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true })
    this.path = join(dataDir, "notifications.json")
  }

  private readAll(): AppNotification[] {
    if (!existsSync(this.path)) return []
    try {
      return JSON.parse(readFileSync(this.path, "utf8")) as AppNotification[]
    } catch {
      return []
    }
  }

  private writeAll(list: AppNotification[]): void {
    writeFileSync(this.path, JSON.stringify(list.slice(-500), null, 2), "utf8")
  }

  notify(input: Omit<AppNotification, "id" | "read" | "createdAt">): AppNotification {
    const notification: AppNotification = { ...input, id: randomUUID().slice(0, 8), read: false, createdAt: Date.now() }
    const all = this.readAll()
    all.push(notification)
    this.writeAll(all)
    notificationLog.info(`notificación ${notification.id} tipo=${notification.kind} campaña=${notification.campaignID ?? "global"} título="${notification.title}"`)
    return notification
  }

  list(filter: { campaignID?: string; unreadOnly?: boolean; limit?: number } = {}): AppNotification[] {
    let all = this.readAll()
    if (filter.campaignID) all = all.filter((n) => n.campaignID === filter.campaignID)
    if (filter.unreadOnly) all = all.filter((n) => !n.read)
    return all.slice(-(filter.limit ?? 100)).reverse()
  }

  markRead(id: string): boolean {
    const all = this.readAll()
    const found = all.find((n) => n.id === id)
    if (!found) return false
    found.read = true
    this.writeAll(all)
    return true
  }

  markAllRead(campaignID?: string): number {
    const all = this.readAll()
    let changed = 0
    for (const n of all) {
      if (!n.read && (!campaignID || n.campaignID === campaignID)) {
        n.read = true
        changed++
      }
    }
    this.writeAll(all)
    return changed
  }

  unreadCount(campaignID?: string): number {
    return this.list({ campaignID, unreadOnly: true, limit: 1000 }).length
  }
}
