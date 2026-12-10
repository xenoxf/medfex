import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Campaign, CampaignStatus } from "../../types/promotion.js"
import { notFound } from "../errors.js"
import { createLogger } from "../logger.js"

const storeLog = createLogger("campaign-store")

/**
 * Persistencia mínima sin DB extra: un manifest.json por campaña dentro de su
 * workspace. Sobrevive reinicios, es inspeccionable por la persona y el agente
 * puede leerlo. Para v1 alcanza; si crece, se migra a SQLite sin cambiar la API.
 */
export class CampaignStore {
  constructor(private readonly campaignsDir: string) {
    mkdirSync(campaignsDir, { recursive: true })
  }

  private manifestPath(campaign: Campaign): string {
    return join(campaign.workspaceDir, "manifest.json")
  }

  save(campaign: Campaign): Campaign {
    campaign.updatedAt = Date.now()
    writeFileSync(this.manifestPath(campaign), JSON.stringify(campaign, null, 2), "utf8")
    storeLog.debug(`manifest guardado campaña=${campaign.id} estado=${campaign.status} sesión=${campaign.sessionID ?? "sin sesión"}`)
    return campaign
  }

  get(id: string): Campaign {
    const dir = join(this.campaignsDir, readdirSync(this.campaignsDir).find((d) => d.startsWith(id)) ?? "")
    const path = join(dir, "manifest.json")
    if (!dir || !existsSync(path)) throw notFound(`Campaña ${id}`)
    return JSON.parse(readFileSync(path, "utf8")) as Campaign
  }

  find(id: string): Campaign | null {
    try {
      return this.get(id)
    } catch {
      return null
    }
  }

  list(): Campaign[] {
    const out: Campaign[] = []
    for (const entry of readdirSync(this.campaignsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const path = join(this.campaignsDir, entry.name, "manifest.json")
      if (existsSync(path)) {
        try { out.push(JSON.parse(readFileSync(path, "utf8")) as Campaign) } catch { /* manifiesto corrupto: se ignora */ }
      }
    }
    return out.sort((a, b) => b.createdAt - a.createdAt)
  }

  update(id: string, patch: Partial<Pick<Campaign, "status" | "channelIDs">> & { sessionID?: string }): Campaign {
    storeLog.info(`actualizando campaña ${id}: ${JSON.stringify({ status: patch.status, channelIDs: patch.channelIDs, sessionID: patch.sessionID })}`)
    const campaign = this.get(id)
    if (patch.status) campaign.status = patch.status as CampaignStatus
    if (patch.channelIDs) campaign.channelIDs = patch.channelIDs
    if (patch.sessionID) campaign.sessionID = patch.sessionID
    return this.save(campaign)
  }

  addDraft(id: string, draftID: string): Campaign {
    storeLog.debug(`añadiendo borrador ${draftID} a la campaña ${id}`)
    const campaign = this.get(id)
    if (!campaign.draftIDs.includes(draftID)) campaign.draftIDs.push(draftID)
    return this.save(campaign)
  }
}
