import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { randomUUID } from "node:crypto"
import type { Draft, DraftStatus, DraftVariant } from "../../types/promotion.js"
import { badRequest, notFound } from "../errors.js"
import type { CampaignStore } from "./CampaignStore.js"
import { createLogger } from "../logger.js"

const draftLog = createLogger("drafts")

/**
 * Borradores de publicación por canal.
 * Doble representación a propósito: JSON (fuente de verdad para la API/UI) +
 * `.md` legible en drafts/ que la persona puede revisar/editar a mano.
 */
export class DraftService {
  constructor(private readonly campaigns: CampaignStore) {}

  private dir(campaignID: string): string {
    const campaign = this.campaigns.get(campaignID)
    const dir = join(campaign.workspaceDir, "drafts")
    mkdirSync(dir, { recursive: true })
    return dir
  }

  private writeMd(draft: Draft): void {
    const campaign = this.campaigns.get(draft.campaignID)
    const md = `# ${draft.title}\n\nCanal: ${draft.channelID} · Estado: ${draft.status}\n\n${draft.body}\n`
    writeFileSync(join(campaign.workspaceDir, "drafts", `${draft.channelID}.md`), md, "utf8")
  }

  create(campaignID: string, input: { channelID: string; title: string; body: string }): Draft {
    if (!input.channelID?.trim() || !input.title?.trim() || !input.body?.trim()) throw badRequest("channelID, title y body son obligatorios")
    const now = Date.now()
    const draft: Draft = { id: randomUUID().slice(0, 8), campaignID, channelID: input.channelID, title: input.title, body: input.body, status: "draft", createdAt: now, updatedAt: now }
    writeFileSync(join(this.dir(campaignID), `${draft.id}.json`), JSON.stringify(draft, null, 2), "utf8")
    this.writeMd(draft)
    draftLog.info(`borrador ${draft.id} creado en campaña ${campaignID} para ${draft.channelID} ("${draft.title}")`)
    this.campaigns.addDraft(campaignID, draft.id)
    return draft
  }

  get(campaignID: string, draftID: string): Draft {
    const path = join(this.dir(campaignID), `${draftID}.json`)
    if (!existsSync(path)) throw notFound(`Borrador ${draftID}`)
    return JSON.parse(readFileSync(path, "utf8")) as Draft
  }

  list(campaignID: string): Draft[] {
    const dir = this.dir(campaignID)
    return readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as Draft)
      .sort((a, b) => b.createdAt - a.createdAt)
  }

  /** Añade una variante A/B al borrador (la ganadora se promueve copiando title/body vía update). */
  addVariant(campaignID: string, draftID: string, variant: DraftVariant): Draft {
    if (!variant.label?.trim() || !variant.title?.trim() || !variant.body?.trim()) throw badRequest("label, title y body son obligatorios")
    const draft = this.get(campaignID, draftID)
    draft.variants = [...(draft.variants ?? []), variant]
    draft.updatedAt = Date.now()
    writeFileSync(join(this.dir(campaignID), `${draft.id}.json`), JSON.stringify(draft, null, 2), "utf8")
    draftLog.info(`variante ${variant.label} añadida al borrador ${draftID} (campaña ${campaignID})`)
    return draft
  }

  update(campaignID: string, draftID: string, patch: { title?: string; body?: string; status?: DraftStatus; publishedUrl?: string }): Draft {
    const draft = this.get(campaignID, draftID)
    Object.assign(draft, patch, { updatedAt: Date.now() })
    writeFileSync(join(this.dir(campaignID), `${draft.id}.json`), JSON.stringify(draft, null, 2), "utf8")
    this.writeMd(draft)
    draftLog.info(`borrador ${draftID} actualizado en campaña ${campaignID}: estado=${draft.status}${draft.publishedUrl ? ` url=${draft.publishedUrl}` : ""}`)
    return draft
  }
}
