import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createHash, randomUUID } from "node:crypto"
import type { CampaignBudget, ChannelHealth, ChannelMetric, CopyWinner, PublicationRecord } from "../../types/promotion.js"
import { badRequest } from "../errors.js"
import type { CampaignStore } from "./CampaignStore.js"
import type { AccountService } from "./AccountService.js"
import type { ChannelCatalogService } from "./ChannelCatalogService.js"
import type { SessionService } from "../opencode/SessionService.js"

function readJsonArray<T>(path: string): T[] {
  if (!existsSync(path)) return []
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T[]
  } catch {
    return []
  }
}
function writeJson(path: string, value: unknown): void {
  mkdirSync(join(path, ".."), { recursive: true })
  writeFileSync(path, JSON.stringify(value, null, 2), "utf8")
}
export const hashTitle = (title: string) => createHash("sha256").update(title.trim().toLowerCase()).digest("hex").slice(0, 16)
export const appKeyOf = (input: { appUrl?: string; appName?: string }) =>
  (input.appUrl ?? input.appName ?? "app").toLowerCase().replace(/^https?:\/\//, "").replace(/\/$/, "")

/** Métricas por canal: alimentan el ranking (canales que ya convirtieron suben). */
export class ChannelMetricsService {
  constructor(private readonly dataDir: string) {}
  private get path() { return join(this.dataDir, "channel-metrics.json") }

  record(metric: Omit<ChannelMetric, "ts"> & { ts?: number }): ChannelMetric {
    const all = readJsonArray<ChannelMetric>(this.path)
    const entry: ChannelMetric = { ...metric, ts: metric.ts ?? Date.now() }
    all.push(entry)
    writeJson(this.path, all)
    return entry
  }

  list(channelID?: string): ChannelMetric[] {
    const all = readJsonArray<ChannelMetric>(this.path)
    return channelID ? all.filter((m) => m.channelID === channelID) : all
  }

  /** Boost aditivo para el recomendador: publicado +2, calidad media x3, registros x0.1 (tope +12). */
  boostFor(channelID: string): number {
    const mine = this.list(channelID)
    if (!mine.length) return 0
    const published = mine.filter((m) => m.status === "published").length
    const quals = mine.map((m) => m.quality ?? 0).filter((q) => q > 0)
    const avgQuality = quals.length ? quals.reduce((a, b) => a + b, 0) / quals.length : 0
    const signups = mine.reduce((a, m) => a + (m.signups ?? 0), 0)
    return Math.min(12, published * 2 + avgQuality * 2 + Math.min(signups, 100) * 0.05)
  }
}

/** Biblioteca de copy ganadora por canal: lo que funcionó se reutiliza como base. */
export class CopyLibraryService {
  constructor(private readonly dataDir: string) {}
  private get path() { return join(this.dataDir, "copy-library.json") }

  save(input: { channelID: string; title: string; body: string; performance?: string }): CopyWinner {
    if (!input.channelID?.trim() || !input.title?.trim() || !input.body?.trim()) throw badRequest("channelID, title y body son obligatorios")
    const winner: CopyWinner = { id: randomUUID().slice(0, 8), createdAt: Date.now(), ...input }
    const all = readJsonArray<CopyWinner>(this.path)
    all.push(winner)
    writeJson(this.path, all)
    return winner
  }

  list(channelID?: string): CopyWinner[] {
    const all = readJsonArray<CopyWinner>(this.path)
    return (channelID ? all.filter((w) => w.channelID === channelID) : all).sort((a, b) => b.createdAt - a.createdAt)
  }
}

/** Guardia anti-duplicados global: mismo producto+canal+título (o mismo producto+canal en 7 días). */
export class PublicationRegistryService {
  constructor(private readonly dataDir: string) {}
  private get path() { return join(this.dataDir, "publications.json") }

  check(input: { appUrl?: string; appName?: string; channelID: string; title: string }) {
    const appKey = appKeyOf(input)
    const titleHash = hashTitle(input.title)
    const all = readJsonArray<PublicationRecord>(this.path)
    const exact = all.find((r) => r.appKey === appKey && r.channelID === input.channelID && r.titleHash === titleHash)
    if (exact) return { duplicate: true, reason: `Ya publicaste este título en ${input.channelID} (${exact.url ?? "sin URL"})`, record: exact }
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000
    const recent = all.find((r) => r.appKey === appKey && r.channelID === input.channelID && r.ts > weekAgo)
    if (recent) return { duplicate: false, warning: `Publicación reciente en ${input.channelID} hace <7 días; evita repetir`, recent }
    return { duplicate: false }
  }

  record(input: { appUrl?: string; appName?: string; channelID: string; title: string; url?: string; campaignID: string }): PublicationRecord {
    const entry: PublicationRecord = {
      appKey: appKeyOf(input),
      channelID: input.channelID,
      titleHash: hashTitle(input.title),
      url: input.url,
      campaignID: input.campaignID,
      ts: Date.now(),
    }
    const all = readJsonArray<PublicationRecord>(this.path)
    all.push(entry)
    writeJson(this.path, all)
    return entry
  }

  list(appKey?: string): PublicationRecord[] {
    const all = readJsonArray<PublicationRecord>(this.path)
    return appKey ? all.filter((r) => r.appKey === appKeyOf({ appUrl: appKey, appName: appKey })) : all
  }
}

/** Presupuesto por campaña desde el coste/tokens reales de la sesión (tope opcional). */
export class CampaignBudgetService {
  constructor(
    private readonly dataDir: string,
    private readonly campaigns: CampaignStore,
    private readonly sessions: SessionService,
  ) {}
  private get path() { return join(this.dataDir, "campaign-budgets.json") }

  private caps(): Record<string, number> {
    if (!existsSync(this.path)) return {}
    try { return JSON.parse(readFileSync(this.path, "utf8")) as Record<string, number> } catch { return {} }
  }

  setCap(campaignID: string, capUsd: number): void {
    if (!(capUsd >= 0)) throw badRequest("capUsd debe ser >= 0")
    const caps = this.caps()
    caps[campaignID] = capUsd
    writeJson(this.path, caps)
  }

  async usage(campaignID: string): Promise<CampaignBudget> {
    const campaign = this.campaigns.get(campaignID)
    let spentUsd = 0, tokensIn = 0, tokensOut = 0
    if (campaign.sessionID) {
      try {
        const info = (await this.sessions.get(campaign.sessionID)) as unknown as { cost?: { amount?: number; usd?: number }; tokens?: { input?: number; output?: number; total?: number } }
        spentUsd = info.cost?.amount ?? info.cost?.usd ?? 0
        tokensIn = info.tokens?.input ?? 0
        tokensOut = info.tokens?.output ?? 0
      } catch { /* sesión aún sin uso */ }
    }
    const capUsd = this.caps()[campaignID]
    return { campaignID, capUsd, spentUsd, tokensIn, tokensOut, overBudget: capUsd !== undefined && spentUsd > capUsd }
  }
}

/**
 * Frescura del catálogo: comprueba en vivo que las URLs de canales/reglas siguen
 * respondiendo y marca obsoletos los chequeos de hace >30 días sin refresco.
 */
export class CatalogFreshnessService {
  constructor(
    private readonly dataDir: string,
    private readonly catalog: ChannelCatalogService,
  ) {}
  private get path() { return join(this.dataDir, "catalog-health.json") }

  private stored(): Record<string, ChannelHealth> {
    if (!existsSync(this.path)) return {}
    try { return JSON.parse(readFileSync(this.path, "utf8")) as Record<string, ChannelHealth> } catch { return {} }
  }

  async check(refresh = false): Promise<ChannelHealth[]> {
    const health = this.stored()
    const now = Date.now()
    const results: ChannelHealth[] = []
    for (const channel of this.catalog.list()) {
      const url = channel.rulesUrl ?? channel.url
      const existing = health[channel.id]
      const needsCheck = refresh || !existing || now - existing.checkedAt > 30 * 24 * 60 * 60 * 1000
      if (needsCheck) {
        let ok = false, status: number | undefined
        try {
          const res = await fetch(url, { method: "GET", redirect: "follow", signal: AbortSignal.timeout(8000), headers: { "user-agent": "MedfexCatalogCheck/0.1" } })
          status = res.status
          ok = res.status >= 200 && res.status < 400
        } catch { ok = false }
        health[channel.id] = { channelID: channel.id, url, checkedAt: now, ok, httpStatus: status, stale: false }
      }
      const entry = health[channel.id]!
      results.push({ ...entry, stale: now - entry.checkedAt > 30 * 24 * 60 * 60 * 1000 })
    }
    writeJson(this.path, health)
    return results
  }
}

/** Biblioteca multicampaña: cuentas, assets y canales ya usados (reuso entre campañas). */
export class LibraryService {
  constructor(
    private readonly campaigns: CampaignStore,
    private readonly accounts: AccountService,
    private readonly metrics: ChannelMetricsService,
    private readonly publications: PublicationRegistryService,
  ) {}

  overview() {
    const campaigns = this.campaigns.list()
    const accountChannels = new Map<string, string[]>()
    for (const campaign of campaigns) {
      for (const account of this.accounts.list(campaign.id)) {
        const list = accountChannels.get(account.username) ?? []
        if (!list.includes(account.channelID)) list.push(account.channelID)
        accountChannels.set(account.username, list)
      }
    }
    return {
      campaigns: campaigns.map((c) => ({ id: c.id, slug: c.slug, status: c.status, appName: c.input.appName, sessionID: c.sessionID })),
      accountsByUsername: Object.fromEntries(accountChannels),
      metrics: this.metrics.list(),
      publications: this.publications.list(),
    }
  }
}
