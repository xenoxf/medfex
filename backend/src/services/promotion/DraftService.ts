import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { randomUUID } from "node:crypto"
import type { Draft, DraftStatus, DraftVariant } from "../../types/promotion.js"
import { AppError, badRequest, notFound } from "../errors.js"
import type { CampaignStore } from "./CampaignStore.js"
import { writeFileAtomicSync } from "../jsonStore.js"
import { createLogger, errorMessage } from "../logger.js"

const draftLog = createLogger("drafts")

const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9_-]*$/

function assertSafeSegment(value: string, what: string): void {
  if (typeof value !== "string" || !SAFE_SEGMENT.test(value)) throw badRequest(`${what} inválido: usa solo letras, números, "_" y "-"`)
}

export class DraftService {
  constructor(private readonly campaigns: CampaignStore) {}

  private dir(campaignID: string): string {
    const campaign = this.campaigns.get(campaignID)
    const dir = join(campaign.workspaceDir, "drafts")
    mkdirSync(dir, { recursive: true })
    return dir
  }

  private writeMd(draft: Draft): void {
    assertSafeSegment(draft.channelID, "channelID")
    const campaign = this.campaigns.get(draft.campaignID)
    const md = `# ${draft.title}\n\nCanal: ${draft.channelID} · Estado: ${draft.status}\n\n${draft.body}\n`
    writeFileAtomicSync(join(campaign.workspaceDir, "drafts", `${draft.channelID}.md`), md)
  }

  create(campaignID: string, input: { channelID: string; title: string; body: string }): Draft {
    if (typeof input.channelID !== "string" || !input.channelID.trim() || typeof input.title !== "string" || !input.title.trim() || typeof input.body !== "string" || !input.body.trim()) throw badRequest("channelID, title y body son obligatorios")
    assertSafeSegment(input.channelID, "channelID")
    const dir = this.dir(campaignID)
    let id = randomUUID().slice(0, 12)
    for (let attempt = 0; attempt < 5 && existsSync(join(dir, `${id}.json`)); attempt++) id = randomUUID().slice(0, 12)
    const now = Date.now()
    const draft: Draft = { id, campaignID, channelID: input.channelID, title: input.title, body: input.body, status: "draft", createdAt: now, updatedAt: now }
    writeFileAtomicSync(join(dir, `${draft.id}.json`), JSON.stringify(draft, null, 2))
    this.writeMd(draft)
    draftLog.info(`borrador ${draft.id} creado en campaña ${campaignID} para ${draft.channelID} ("${draft.title}")`)
    this.campaigns.addDraft(campaignID, draft.id)
    return draft
  }

  get(campaignID: string, draftID: string): Draft {
    assertSafeSegment(draftID, "draftID")
    const path = join(this.dir(campaignID), `${draftID}.json`)
    if (!existsSync(path)) throw notFound(`Borrador ${draftID}`)
    try {
      return JSON.parse(readFileSync(path, "utf8")) as Draft
    } catch (err) {
      draftLog.error(`borrador corrupto campaña=${campaignID} borrador=${draftID} archivo=${path}`, errorMessage(err))
      throw new AppError("CORRUPT_DATA", 500, `El borrador ${draftID} de la campaña ${campaignID} está corrupto`, err)
    }
  }

  list(campaignID: string): Draft[] {
    const dir = this.dir(campaignID)
    const out: Draft[] = []
    for (const f of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
      try {
        out.push(JSON.parse(readFileSync(join(dir, f), "utf8")) as Draft)
      } catch {
        draftLog.warn(`borrador corrupto ignorado: ${f}`)
      }
    }
    return out.sort((a, b) => b.createdAt - a.createdAt)
  }

  addVariant(campaignID: string, draftID: string, variant: DraftVariant): Draft {
    if (typeof variant?.label !== "string" || !variant.label.trim() || typeof variant.title !== "string" || !variant.title.trim() || typeof variant.body !== "string" || !variant.body.trim()) throw badRequest("label, title y body son obligatorios")
    const draft = this.get(campaignID, draftID)
    draft.variants = [...(draft.variants ?? []), variant]
    draft.updatedAt = Date.now()
    writeFileAtomicSync(join(this.dir(campaignID), `${draft.id}.json`), JSON.stringify(draft, null, 2))
    draftLog.info(`variante ${variant.label} añadida al borrador ${draftID} (campaña ${campaignID})`)
    return draft
  }

  update(campaignID: string, draftID: string, patch: { title?: string; body?: string; status?: DraftStatus; publishedUrl?: string; channelID?: string }): Draft {
    const draft = this.get(campaignID, draftID)
    const draftStatuses: DraftStatus[] = ["draft", "pending_approval", "approved", "published", "rejected"]
    if (patch.status !== undefined && !draftStatuses.includes(patch.status)) throw badRequest(`status inválido: ${String(patch.status)}. Válidos: ${draftStatuses.join(", ")}`)
    if (patch.title !== undefined && (typeof patch.title !== "string" || !patch.title.trim())) throw badRequest("title no puede quedar vacío")
    if (patch.body !== undefined && (typeof patch.body !== "string" || !patch.body.trim())) throw badRequest("body no puede quedar vacío")
    if (patch.publishedUrl !== undefined && typeof patch.publishedUrl !== "string") throw badRequest("publishedUrl debe ser un string")
    if (patch.channelID !== undefined) assertSafeSegment(patch.channelID, "channelID")
    if (patch.title !== undefined) draft.title = patch.title
    if (patch.body !== undefined) draft.body = patch.body
    if (patch.status !== undefined) draft.status = patch.status
    if (patch.publishedUrl !== undefined) draft.publishedUrl = patch.publishedUrl
    if (patch.channelID !== undefined) draft.channelID = patch.channelID
    draft.updatedAt = Date.now()
    writeFileAtomicSync(join(this.dir(campaignID), `${draft.id}.json`), JSON.stringify(draft, null, 2))
    this.writeMd(draft)
    draftLog.info(`borrador ${draftID} actualizado en campaña ${campaignID}: estado=${draft.status}${draft.publishedUrl ? ` url=${draft.publishedUrl}` : ""}`)
    return draft
  }
}
