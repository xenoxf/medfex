import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import type { Campaign, CampaignStatus, PromotionInput } from "../../types/promotion.js"
import { isValidWebsiteMode } from "./websiteMode.js"
import { PROMOTION_CATEGORIES, PROMOTION_GOALS, isPromotionCategory, isPromotionGoal } from "./promotionTarget.js"
import { AppError, badRequest, notFound } from "../errors.js"
import { writeFileAtomicSync } from "../jsonStore.js"
import { createLogger, errorMessage } from "../logger.js"

const storeLog = createLogger("campaign-store")

export class CampaignStore {
  constructor(private readonly campaignsDir: string) {
    mkdirSync(campaignsDir, { recursive: true })
  }

  private manifestPath(campaign: Campaign): string {
    return join(campaign.workspaceDir, "manifest.json")
  }

  save(campaign: Campaign): Campaign {
    campaign.updatedAt = Date.now()
    writeFileAtomicSync(this.manifestPath(campaign), JSON.stringify(campaign, null, 2))
    storeLog.debug(`manifest guardado campaña=${campaign.id} estado=${campaign.status} sesión=${campaign.sessionID ?? "sin sesión"}`)
    return campaign
  }

  private dirNameFor(id: string): string {
    if (!id || /[\\/]/.test(id) || id === "." || id === "..") throw notFound(`Campaña ${id}`)
    const dirName = readdirSync(this.campaignsDir).sort().find((d) => d === id || d.startsWith(`${id}-`))
    if (!dirName) throw notFound(`Campaña ${id}`)
    return dirName
  }

  get(id: string): Campaign {
    const dirName = this.dirNameFor(id)
    const path = join(this.campaignsDir, dirName, "manifest.json")
    if (!existsSync(path)) throw notFound(`Campaña ${id}`)
    try {
      return JSON.parse(readFileSync(path, "utf8")) as Campaign
    } catch (err) {
      const backup = `${path}.corrupt-${Date.now()}`
      try {
        copyFileSync(path, backup)
      } catch (copyErr) {
        storeLog.error(`manifest corrupto de la campaña ${id} en ${path} y no se pudo copiar el respaldo`, errorMessage(copyErr))
      }
      storeLog.error(`manifest corrupto de la campaña ${id} en ${path}; respaldo en ${backup}`, errorMessage(err))
      throw new AppError("CORRUPT_DATA", 500, `El manifest de la campaña ${id} está corrupto (respaldo guardado junto al original)`, err)
    }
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
        try {
          out.push(JSON.parse(readFileSync(path, "utf8")) as Campaign)
        } catch (err) {
          storeLog.warn(`manifest corrupto ignorado en el listado: ${path}`, errorMessage(err))
        }
      }
    }
    return out.sort((a, b) => b.createdAt - a.createdAt)
  }

  update(id: string, patch: Partial<Pick<Campaign, "status" | "channelIDs">> & { sessionID?: string }): Campaign {
    const statuses: CampaignStatus[] = ["draft", "researching", "waiting", "ready_to_review", "approved", "publishing", "done", "failed", "archived"]
    if (patch.status !== undefined && !statuses.includes(patch.status)) throw badRequest(`status inválido: ${String(patch.status)}. Válidos: ${statuses.join(", ")}`)
    if (patch.channelIDs !== undefined && (!Array.isArray(patch.channelIDs) || patch.channelIDs.some((c) => typeof c !== "string"))) throw badRequest("channelIDs debe ser un array de strings")
    if (patch.sessionID !== undefined && (typeof patch.sessionID !== "string" || !patch.sessionID.trim())) throw badRequest("sessionID debe ser un string no vacío")
    storeLog.info(`actualizando campaña ${id}: ${JSON.stringify({ status: patch.status, channelIDs: patch.channelIDs, sessionID: patch.sessionID })}`)
    const campaign = this.get(id)
    if (patch.status) campaign.status = patch.status as CampaignStatus
    if (patch.channelIDs) campaign.channelIDs = patch.channelIDs
    if (patch.sessionID) campaign.sessionID = patch.sessionID
    return this.save(campaign)
  }

  delete(id: string): Campaign {
    const campaign = this.get(id)
    const dir = join(this.campaignsDir, this.dirNameFor(id))
    storeLog.info(`borrando la carpeta de la campaña ${id}: ${dir}`)
    rmSync(dir, { recursive: true, force: true })
    storeLog.info(`campaña ${id} borrada: ya no aparece en el listado`)
    return campaign
  }

  findBySessionID(sessionID: string): Campaign | null {
    if (!sessionID) return null
    return this.list().find((campaign) => campaign.sessionID === sessionID) ?? null
  }

  applyExecutionOutcome(sessionID: string, outcome: "started" | "succeeded" | "interrupted" | "failed"): Campaign | null {
    const campaign = this.findBySessionID(sessionID)
    if (!campaign) return null
    if (campaign.status === "done" || campaign.status === "archived") return campaign
    const next: CampaignStatus = outcome === "failed" ? "failed" : outcome === "started" ? "researching" : "waiting"
    if (campaign.status === next) return campaign
    storeLog.info(`campaña ${campaign.id}: estado ${campaign.status} -> ${next} por evento de ejecución (${outcome})`)
    return this.update(campaign.id, { status: next })
  }

  updateInput(id: string, patch: Partial<PromotionInput>): Campaign {
    if (patch.websiteMode !== undefined && !isValidWebsiteMode(patch.websiteMode)) throw badRequest(`websiteMode inválido: ${String(patch.websiteMode)}. Válidos: none, create, existing`)
    if (patch.category !== undefined && !isPromotionCategory(patch.category)) throw badRequest(`category inválida: ${String(patch.category)}. Válidas: ${PROMOTION_CATEGORIES.join(", ")} (o deja el campo libre y se detecta del texto; para algo a medida usa custom)`)
    if (patch.goal !== undefined && !isPromotionGoal(patch.goal)) throw badRequest(`goal inválido: ${String(patch.goal)}. Válidos: ${PROMOTION_GOALS.join(", ")} (o deja el campo libre y se detecta del texto)`)
    const campaign = this.get(id)
    campaign.input = { ...campaign.input, ...patch }
    storeLog.info(`campaña ${id}: input actualizado (${Object.keys(patch).join(", ")}) websiteMode=${campaign.input.websiteMode ?? "sin definir"}`)
    return this.save(campaign)
  }

  addDraft(id: string, draftID: string): Campaign {
    storeLog.debug(`añadiendo borrador ${draftID} a la campaña ${id}`)
    const campaign = this.get(id)
    if (!campaign.draftIDs.includes(draftID)) campaign.draftIDs.push(draftID)
    return this.save(campaign)
  }
}
