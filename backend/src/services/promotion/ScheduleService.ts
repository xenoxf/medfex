import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { randomUUID } from "node:crypto"
import type { ScheduleKind, ScheduledJob } from "../../types/promotion.js"
import { badRequest, notFound } from "../errors.js"
import type { CampaignStore } from "./CampaignStore.js"
import type { SessionService } from "../opencode/SessionService.js"
import type { NotificationService } from "./NotificationService.js"
import type { AuditService } from "./AuditService.js"
import { createLogger, errorMessage } from "../logger.js"

const scheduleLog = createLogger("schedules")

export interface CreateJobInput {
  kind: ScheduleKind
  channelID?: string
  runAt?: number
  inDays?: number
  inHours?: number
  recurDays?: number
  text?: string
}

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Calendario de campañas: convierte la promoción en un proceso que trabaja
 * durante semanas, no en un disparo único.
 * - queue_release: reservas de cola gratuita (TinyLaunch, MakerHunt, Uneed…)
 *   que el agente aparta el día 1 y ejecuta cuando llega la fecha.
 * - weekly_review: revisión autónoma semanal (canales nuevos, métricas, reposts).
 * - repost/custom: recordatorios programados con texto libre.
 * Al vencer: prompt a la sesión de la campaña + notificación + auditoría.
 * El loop corre dentro del sidecar (setInterval); los jobs persisten en disco.
 */
export class ScheduleService {
  private readonly path: string
  private timer: NodeJS.Timeout | null = null

  constructor(
    private readonly deps: {
      dataDir: string
      campaigns: CampaignStore
      sessions: SessionService
      notifications: NotificationService
      audit: AuditService
    },
  ) {
    mkdirSync(deps.dataDir, { recursive: true })
    this.path = join(deps.dataDir, "schedules.json")
  }

  private readAll(): ScheduledJob[] {
    if (!existsSync(this.path)) return []
    try {
      return JSON.parse(readFileSync(this.path, "utf8")) as ScheduledJob[]
    } catch {
      return []
    }
  }

  private writeAll(jobs: ScheduledJob[]): void {
    writeFileSync(this.path, JSON.stringify(jobs, null, 2), "utf8")
  }

  create(campaignID: string, input: CreateJobInput): ScheduledJob {
    this.deps.campaigns.get(campaignID) // 404 si no existe
    const now = Date.now()
    const runAt = input.runAt ?? (now + (input.inDays ?? 0) * DAY_MS + (input.inHours ?? 0) * 60 * 60 * 1000)
    if (!Number.isFinite(runAt)) throw badRequest("runAt/inDays inválido")
    const job: ScheduledJob = {
      id: randomUUID().slice(0, 8),
      campaignID,
      kind: input.kind,
      channelID: input.channelID,
      runAt,
      recurDays: input.recurDays,
      text: input.text,
      status: "pending",
      runs: 0,
      createdAt: now,
    }
    const all = this.readAll()
    all.push(job)
    this.writeAll(all)
    scheduleLog.info(`tarea ${job.id} programada campaña=${campaignID} tipo=${job.kind} canal=${job.channelID ?? "-"} ejecuta=${new Date(job.runAt).toISOString()}${job.recurDays ? ` cada ${job.recurDays}d` : ""}`)
    return job
  }

  /** Atajo: reserva de cola de launch para una fecha (o en N días). */
  bookQueue(campaignID: string, input: { channelID: string; expectedAt?: number; inDays?: number }) {
    if (!input.channelID?.trim()) throw badRequest("channelID es obligatorio")
    return this.create(campaignID, { kind: "queue_release", channelID: input.channelID, runAt: input.expectedAt, inDays: input.inDays })
  }

  /** Revisión semanal autónoma recurrente de la campaña. */
  weeklyReview(campaignID: string, firstInDays = 7) {
    return this.create(campaignID, { kind: "weekly_review", inDays: firstInDays, recurDays: 7 })
  }

  list(campaignID?: string): ScheduledJob[] {
    const all = this.readAll()
    const filtered = campaignID ? all.filter((j) => j.campaignID === campaignID) : all
    return filtered.sort((a, b) => a.runAt - b.runAt)
  }

  cancel(jobID: string): ScheduledJob {
    const all = this.readAll()
    const job = all.find((j) => j.id === jobID)
    if (!job) throw notFound(`Job ${jobID}`)
    job.status = "cancelled"
    this.writeAll(all)
    scheduleLog.info(`tarea ${jobID} cancelada (campaña ${job.campaignID})`)
    return job
  }

  start(intervalMs = 30_000): void {
    if (this.timer) return
    scheduleLog.info(`arrancando el calendario: revisión cada ${intervalMs}ms`)
    this.timer = setInterval(() => void this.tick(), intervalMs)
    this.timer.unref?.()
    void this.tick()
  }

  stop(): void {
    if (this.timer) scheduleLog.info("parando el calendario")
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  /** Ejecuta los jobs vencidos. Devuelve los ejecutados (útil en tests). */
  async tick(): Promise<ScheduledJob[]> {
    const now = Date.now()
    const all = this.readAll()
    const due = all.filter((j) => j.status === "pending" && j.runAt <= now)
    if (due.length > 0) scheduleLog.info(`tick del calendario: ${due.length} tarea(s) vencidas de ${all.length} en total`)
    else scheduleLog.debug(`tick del calendario: nada vencido (${all.length} tareas en total)`)
    const executed: ScheduledJob[] = []
    for (const job of due) {
      scheduleLog.info(`ejecutando tarea ${job.id} tipo=${job.kind} campaña=${job.campaignID} canal=${job.channelID ?? "-"}`)
      job.status = "running"
      this.writeAll(all)
      try {
        const campaign = this.deps.campaigns.get(job.campaignID)
        if (!campaign.sessionID) throw new Error("La campaña no tiene sesión activa")
        await this.deps.sessions.prompt(campaign.sessionID, { text: this.taskText(job) })
        job.runs++
        job.lastRunAt = now
        job.lastError = undefined
        if (job.recurDays && job.recurDays > 0) {
          job.runAt = now + job.recurDays * DAY_MS
          job.status = "pending"
        } else {
          job.status = "done"
        }
        this.deps.notifications.notify({
          campaignID: job.campaignID,
          channelID: job.channelID,
          kind: "job_due",
          title: `Tarea programada ejecutada: ${job.kind}`,
          body: job.channelID ? `Canal ${job.channelID} (campaña ${job.campaignID})` : `Campaña ${job.campaignID}`,
        })
        this.deps.audit.record({ campaignID: job.campaignID, sessionID: campaign.sessionID, action: "schedule.executed", detail: { jobID: job.id, kind: job.kind, channelID: job.channelID } })
        scheduleLog.info(`tarea ${job.id} ejecutada: prompt enviado a la sesión ${campaign.sessionID}`)
      } catch (err) {
        scheduleLog.error(`tarea ${job.id} falló`, errorMessage(err))
        job.status = "failed"
        job.lastError = err instanceof Error ? err.message : String(err)
        job.lastRunAt = now
        this.deps.notifications.notify({
          campaignID: job.campaignID,
          channelID: job.channelID,
          kind: "blocked",
          title: `No se pudo ejecutar: ${job.kind}`,
          body: job.lastError,
        })
        this.deps.audit.record({ campaignID: job.campaignID, action: "schedule.failed", detail: { jobID: job.id, kind: job.kind, error: job.lastError } })
      }
      executed.push({ ...job })
      this.writeAll(all)
    }
    scheduleLog.debug(`tick terminado: ${executed.length} tarea(s) procesadas`)
    return executed
  }

  private taskText(job: ScheduledJob): string {
    switch (job.kind) {
      case "queue_release":
        return `Tu reserva de cola gratuita en ${job.channelID ?? "un canal de launch"} vence hoy. Ejecuta el lanzamiento: lee drafts/${job.channelID ?? ""}.md (crea el borrador si falta), publica con sus assets, verifica la URL y actualiza RESUMEN.md. Si el canal cambió de reglas/colores, adáptate y documéntalo.`
      case "weekly_review":
        return "REVISIÓN SEMANAL autónoma de esta campaña: 1) revisa qué canales rindieron (métricas/registros si los hay) y anótalo; 2) busca canales nuevos del nicho y propón/reserva los gratuitos mejores; 3) refresca evergreens flojos (AlternativeTo, directorios) si tocaron techo; 4) responde comentarios pendientes si los hay; 5) actualiza RESUMEN.md con el parte semanal y la siguiente acción."
      case "repost":
        return job.text ?? `Repost programado${job.channelID ? ` para ${job.channelID}` : ""}: refresca la publicación con un ángulo nuevo (no copies el texto anterior) y verifica.`
      default:
        return job.text ?? "Tarea programada de campaña: revisa RESUMEN.md y ejecuta el siguiente paso pendiente."
    }
  }
}
