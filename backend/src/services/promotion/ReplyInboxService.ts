import { join } from "node:path"
import { randomUUID } from "node:crypto"
import type { CampaignReply, ReplyStatus } from "../../types/promotion.js"
import { badRequest, notFound } from "../errors.js"
import type { CampaignStore } from "./CampaignStore.js"
import type { GenerateService } from "../opencode/ExtraServices.js"
import { createLogger, errorMessage } from "../logger.js"
import { readJsonArray, writeFileAtomicSync } from "../jsonStore.js"

const inboxLog = createLogger("inbox")

export class ReplyInboxService {
  constructor(
    private readonly campaigns: CampaignStore,
    private readonly generate?: GenerateService,
  ) {}

  private path(campaignID: string): string {
    return join(this.campaigns.get(campaignID).workspaceDir, "replies.json")
  }

  private readAll(campaignID: string): CampaignReply[] {
    return readJsonArray<CampaignReply>(this.path(campaignID))
  }

  private writeAll(campaignID: string, replies: CampaignReply[]): void {
    writeFileAtomicSync(this.path(campaignID), JSON.stringify(replies, null, 2))
  }

  add(campaignID: string, input: { channelID: string; author?: string; text: string; url?: string }): CampaignReply {
    if (typeof input?.channelID !== "string" || !input.channelID.trim() || typeof input.text !== "string" || !input.text.trim()) throw badRequest("channelID y text son obligatorios")
    const reply: CampaignReply = { id: randomUUID().slice(0, 8), campaignID, status: "new", createdAt: Date.now(), ...input }
    const all = this.readAll(campaignID)
    all.push(reply)
    this.writeAll(campaignID, all)
    inboxLog.info(`comentario registrado campaña=${campaignID} canal=${reply.channelID} autor=${reply.author ?? "anónimo"} id=${reply.id}`)
    return reply
  }

  list(campaignID: string, status?: ReplyStatus): CampaignReply[] {
    const all = this.readAll(campaignID)
    return (status ? all.filter((r) => r.status === status) : all).sort((a, b) => b.createdAt - a.createdAt)
  }

  async suggest(campaignID: string, replyID: string): Promise<CampaignReply> {
    const all = this.readAll(campaignID)
    const reply = all.find((r) => r.id === replyID)
    if (!reply) throw notFound(`Respuesta ${replyID}`)
    let suggestion: string | undefined
    inboxLog.info(`sugiriendo respuesta para el comentario ${replyID} en canal ${reply.channelID}`)
    if (this.generate) {
      try {
        const out = await this.generate.text(
          `Eres el maker de este producto. Alguien comentó esto en ${reply.channelID}: "${reply.text}". Escribe UNA respuesta breve, honesta y útil (sin vender humo, sin disculpas excesivas). Si critican algo cierto, reconócelo.`,
        )
        suggestion = out.text?.trim() || undefined
        inboxLog.debug(`respuesta sugerida por el modelo para ${replyID}: ${suggestion?.length ?? 0} chars`)
      } catch (err) {
        inboxLog.warn("falló la sugerencia por modelo; uso la plantilla de respaldo", errorMessage(err))
      }
    } else {
      inboxLog.debug("sin GenerateService: uso la plantilla de respaldo directamente")
    }
    reply.suggestedReply = suggestion ?? `Gracias por el comentario. Sobre "${reply.text.slice(0, 80)}": lo reviso y te respondo con datos en cuanto pueda — si me dices tu caso concreto, te ayudo mejor.`
    reply.status = "suggested"
    this.writeAll(campaignID, all)
    return reply
  }

  update(campaignID: string, replyID: string, patch: { status?: ReplyStatus; suggestedReply?: string }): CampaignReply {
    const all = this.readAll(campaignID)
    const reply = all.find((r) => r.id === replyID)
    if (!reply) throw notFound(`Respuesta ${replyID}`)
    if (patch.status !== undefined) reply.status = patch.status
    if (patch.suggestedReply !== undefined) reply.suggestedReply = patch.suggestedReply
    this.writeAll(campaignID, all)
    return reply
  }
}
