import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { randomUUID } from "node:crypto"
import type { AppNotification } from "../../types/promotion.js"
import { createLogger } from "../logger.js"
import { readJsonArray, writeFileAtomicSync } from "../jsonStore.js"

const notificationLog = createLogger("notifications")

export class NotificationService {
  private readonly path: string

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true })
    this.path = join(dataDir, "notifications.json")
  }

  private readAll(): AppNotification[] {
    return readJsonArray<AppNotification>(this.path)
  }

  private writeAll(list: AppNotification[]): void {
    writeFileAtomicSync(this.path, JSON.stringify(list.slice(-500), null, 2))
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
    const limit = filter.limit ?? 100
    if (!(limit > 0)) return []
    let all = this.readAll()
    if (filter.campaignID) all = all.filter((n) => n.campaignID === filter.campaignID)
    if (filter.unreadOnly) all = all.filter((n) => !n.read)
    return all.slice(-limit).reverse()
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
