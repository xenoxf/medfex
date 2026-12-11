import { createLogger, errorMessage } from "../logger.js"
import type { ModelRefInput } from "../../types/opencode.js"
import type { OpenCodeHostService } from "./OpenCodeHostService.js"
import type { SessionService } from "./SessionService.js"
import type { CampaignStore } from "../promotion/CampaignStore.js"

const fallbackLog = createLogger("model-fallback")

export const MODEL_FALLBACK_MAX_ATTEMPTS = 6
export const MODEL_FALLBACK_EPISODE_RESET_MS = 10 * 60 * 1000

export interface FallbackCandidate {
  providerID: string
  id: string
  multimodalScore: number
  contextLimit: number
  costTotal: number
  free: boolean
}

type RawRecord = Record<string, any>

const MODALITY_WEIGHTS: Record<string, number> = {
  video: 40,
  image: 30,
  realtime: 25,
  audio: 15,
  pdf: 10,
  file: 10,
  document: 10,
}

export function parseModelRef(value: string): ModelRefInput | undefined {
  const trimmed = value.trim()
  if (!trimmed) return undefined
  const slash = trimmed.indexOf("/")
  if (slash <= 0 || slash === trimmed.length - 1) return undefined
  return { providerID: trimmed.slice(0, slash), id: trimmed.slice(slash + 1) }
}

export function parseModelFallbackChain(raw: string | undefined): ModelRefInput[] {
  if (!raw) return []
  const seen = new Set<string>()
  const chain: ModelRefInput[] = []
  for (const part of raw.split(",")) {
    const ref = parseModelRef(part)
    if (!ref) {
      if (part.trim()) fallbackLog.warn(`fallback de modelo ignorado (formato provider/model): ${part.trim().slice(0, 60)}`)
      continue
    }
    const key = modelKey(ref)
    if (seen.has(key)) continue
    seen.add(key)
    chain.push(ref)
  }
  return chain
}

export function modelKey(ref: { providerID: string; id: string }): string {
  return `${ref.providerID}/${ref.id}`
}

function asRecord(value: unknown): RawRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as RawRecord) : {}
}

export function multimodalScore(model: unknown): number {
  const record = asRecord(model)
  const capabilities = asRecord(record.capabilities)
  const inputs = Array.isArray(capabilities.input) ? capabilities.input : []
  let score = 0
  for (const rawInput of inputs) {
    const modality = String(rawInput).toLowerCase().trim()
    if (modality === "text" || !modality) continue
    score += MODALITY_WEIGHTS[modality] ?? 8
  }
  if (capabilities.tools === true) score += 5
  return score
}

function contextLimitOf(model: RawRecord): number {
  const limit = asRecord(model.limit)
  return typeof limit.context === "number" && Number.isFinite(limit.context) ? limit.context : 0
}

function costTotalOf(model: RawRecord): number {
  const costs = Array.isArray(model.cost) ? model.cost : []
  let total = 0
  for (const rawCost of costs) {
    const cost = asRecord(rawCost)
    if (typeof cost.input === "number") total += cost.input
    if (typeof cost.output === "number") total += cost.output
  }
  return total
}

const OPENROUTER_PAID_ROUTER_ID = "openrouter/auto"

function candidateFromModel(model: unknown): FallbackCandidate | undefined {
  const record = asRecord(model)
  const type = typeof record.type === "string" ? record.type.toLowerCase() : ""
  if (type && type !== "chat") return undefined
  if (typeof record.providerID === "string" && record.providerID.toLowerCase() === "openrouter" && typeof record.modelID === "string" && record.modelID.toLowerCase() === OPENROUTER_PAID_ROUTER_ID) return undefined
  if (record.enabled === false) return undefined
  if (typeof record.status === "string" && record.status.toLowerCase() === "deprecated") return undefined
  const capabilities = asRecord(record.capabilities)
  if (capabilities.tools === false) return undefined
  const providerID = typeof record.providerID === "string" ? record.providerID : ""
  const modelID = typeof record.modelID === "string" && record.modelID ? record.modelID : ""
  const rawID = typeof record.id === "string" ? record.id : ""
  if (!providerID || (!modelID && !rawID)) return undefined
  const id = modelID || (rawID.startsWith(`${providerID}/`) ? rawID.slice(providerID.length + 1) : rawID)
  if (!id) return undefined
  const costTotal = costTotalOf(record)
  return { providerID, id, multimodalScore: multimodalScore(record), contextLimit: contextLimitOf(record), costTotal, free: costTotal === 0 }
}

export function rankFallbackModels(models: unknown[], exclude: Array<{ providerID: string; id: string }> = []): FallbackCandidate[] {
  const excluded = new Set(exclude.map(modelKey))
  const seen = new Set<string>()
  const candidates: FallbackCandidate[] = []
  for (const model of models) {
    const candidate = candidateFromModel(model)
    if (!candidate) continue
    const key = modelKey(candidate)
    if (excluded.has(key) || seen.has(key)) continue
    seen.add(key)
    candidates.push(candidate)
  }
  return candidates.sort((a, b) =>
    b.multimodalScore - a.multimodalScore ||
    Number(b.free) - Number(a.free) ||
    b.contextLimit - a.contextLimit ||
    a.costTotal - b.costTotal ||
    modelKey(a).localeCompare(modelKey(b)),
  )
}

export interface ModelErrorClassification {
  recoverable: boolean
  label: string
}

export function classifyModelError(error: unknown): ModelErrorClassification {
  const record = asRecord(error)
  const type = String(record.type ?? record.code ?? "").toLowerCase()
  const message = String(record.message ?? "").toLowerCase()
  const status = typeof record.status === "number" ? record.status : undefined
  if (/(content[-_ ]?filter|content_policy|safety)/.test(type) || /(content filter|content_policy)/.test(message)) return { recoverable: false, label: "content-filter" }
  if (/(abort|cancel)/.test(type) || /\bUSER_CANCELLED\b/.test(String(record.message ?? ""))) return { recoverable: false, label: "cancelled" }
  if (type.startsWith("provider.")) return { recoverable: true, label: type || "provider" }
  if (status !== undefined && status >= 500) return { recoverable: true, label: `http-${status}` }
  if (status === 429 || /(free.?usage.?limit|free.?limit|quota|rate.?limit|too many requests|overloaded|capacity|try again later)/.test(`${type} ${message}`)) return { recoverable: true, label: "quota-or-rate-limit" }
  if (status === 401 || status === 403 || /(unauthor|unauthenticated|invalid api key|authentication|permission denied|forbidden)/.test(`${type} ${message}`)) return { recoverable: true, label: "auth" }
  if (status === 404 || /(model[^.\n]{0,40}(not found|unavailable|does not exist|no longer)|no such model|unknown model)/.test(message)) return { recoverable: true, label: "model-not-found" }
  if (status === 408 || status === 502 || status === 503 || status === 504 || /(timed? ?out|timeout|temporarily unavailable|service unavailable|bad gateway|gateway timeout|connection (reset|refused|closed)|network|fetch failed|econnreset|etimedout)/.test(`${type} ${message}`)) return { recoverable: true, label: "transient-provider" }
  if (/(unsupported[^.\n]{0,50}(image|video|audio|pdf|modalit|media|file)|does not support[^.\n]{0,50}(image|video|audio|pdf|modalit|media|file)|input modality|media input)/.test(message)) return { recoverable: true, label: "unsupported-modality" }
  if (/(context[^.\n]{0,30}(exceed|too long|limit)|maximum context|too many tokens|prompt is too long)/.test(message)) return { recoverable: true, label: "context-limit-next-model" }
  return { recoverable: false, label: type || "unknown" }
}

interface Episode {
  tried: string[]
  attempts: number
  locked: boolean
  lastFailureAt: number
  lastPromptText: string
}

export interface FallbackDeps {
  hosts: OpenCodeHostService
  sessions: Pick<SessionService, "get" | "switchModel" | "prompt">
  campaigns?: Pick<CampaignStore, "findBySessionID">
  configuredChain?: ModelRefInput[]
  maxAttempts?: number
}

export const MODEL_FALLBACK_CONTINUATION = "Nota interna de la app (no visible para la persona): el modelo anterior falló a mitad de camino y la app ya cambió a otro modelo por ti. Sigue la campaña desde donde iba: revisa el último mensaje, brief.md, RESUMEN.md y la carpeta drafts/ para saber qué queda pendiente, y continúa sin repetir lo ya hecho ni volver a pedir nada que ya tengas."

export class ModelFallbackService {
  private readonly episodes = new Map<string, Episode>()
  private readonly maxAttempts: number

  constructor(private readonly deps: FallbackDeps) {
    this.maxAttempts = deps.maxAttempts && deps.maxAttempts > 0 ? Math.floor(deps.maxAttempts) : MODEL_FALLBACK_MAX_ATTEMPTS
  }

  notePrompt(sessionID: string, text: string): void {
    const episode = this.episodes.get(sessionID)
    if (!episode) {
      this.episodes.set(sessionID, { tried: [], attempts: 0, locked: false, lastFailureAt: 0, lastPromptText: text })
      return
    }
    episode.lastPromptText = text
    if (episode.lastFailureAt > 0 && Date.now() - episode.lastFailureAt > MODEL_FALLBACK_EPISODE_RESET_MS && !episode.locked) {
      fallbackLog.info(`episodio de fallback reiniciado en sesión ${sessionID} (último fallo hace más de ${Math.round(MODEL_FALLBACK_EPISODE_RESET_MS / 60000)} min)`)
      episode.tried = []
      episode.attempts = 0
    }
  }

  resetEpisode(sessionID: string): void {
    const episode = this.episodes.get(sessionID)
    if (!episode) return
    if (episode.tried.length > 0 || episode.attempts > 0) fallbackLog.info(`episodio de fallback cerrado en sesión ${sessionID} tras éxito (intentos=${episode.attempts})`)
    this.episodes.delete(sessionID)
  }

  triedModels(sessionID: string): string[] {
    return [...(this.episodes.get(sessionID)?.tried ?? [])]
  }

  async handleExecutionFailed(sessionID: string, error: unknown): Promise<{ switched: boolean; model?: ModelRefInput; exhausted?: boolean }> {
    const classification = classifyModelError(error)
    if (!classification.recoverable) {
      fallbackLog.debug(`fallo no recuperable con cambio de modelo en sesión ${sessionID} (${classification.label}); no reintento`)
      return { switched: false }
    }
    const episode = this.episodes.get(sessionID) ?? { tried: [], attempts: 0, locked: false, lastFailureAt: 0, lastPromptText: "" }
    this.episodes.set(sessionID, episode)
    if (episode.locked) {
      fallbackLog.debug(`fallback ya en curso en sesión ${sessionID}; ignoro este fallo duplicado`)
      return { switched: false }
    }
    episode.locked = true
    episode.lastFailureAt = Date.now()
    try {
      const current = await this.currentModelOf(sessionID)
      if (current && !episode.tried.includes(modelKey(current))) episode.tried.push(modelKey(current))
      if (episode.attempts >= this.maxAttempts) {
        fallbackLog.warn(`fallback agotado en sesión ${sessionID}: ${episode.attempts}/${this.maxAttempts} cambios ya probados (${episode.tried.join(", ") || "sin modelo conocido"})`)
        return { switched: false, exhausted: true }
      }
      const candidates = await this.candidatesExcluding(sessionID, episode.tried, classification.label, current?.providerID)
      if (candidates.length === 0) {
        fallbackLog.warn(`sin modelos alternativos disponibles para la sesión ${sessionID} tras el fallo ${classification.label}; dejo la campaña en pausa`)
        return { switched: false, exhausted: true }
      }
      for (const candidate of candidates) {
        if (episode.attempts >= this.maxAttempts) break
        const ref: ModelRefInput = { providerID: candidate.providerID, id: candidate.id }
        episode.attempts++
        try {
          fallbackLog.info(`cambiando de modelo en sesión ${sessionID} tras ${classification.label}: ${episode.tried.at(-1) ?? "?"} -> ${modelKey(ref)} (multimodal=${candidate.multimodalScore}, intento ${episode.attempts}/${this.maxAttempts})`)
          await this.deps.sessions.switchModel(sessionID, ref)
        } catch (err) {
          fallbackLog.warn(`el modelo ${modelKey(ref)} no se pudo activar en sesión ${sessionID}; pruebo el siguiente`, errorMessage(err))
          if (!episode.tried.includes(modelKey(ref))) episode.tried.push(modelKey(ref))
          continue
        }
        if (!episode.tried.includes(modelKey(ref))) episode.tried.push(modelKey(ref))
        await this.deps.sessions.prompt(sessionID, { text: MODEL_FALLBACK_CONTINUATION, metadata: { medfexInternal: true, origin: "medfex-internal", fallbackModel: modelKey(ref) } })
        fallbackLog.info(`turno relanzado con ${modelKey(ref)} en sesión ${sessionID} tras ${classification.label}`)
        return { switched: true, model: ref }
      }
      fallbackLog.warn(`ningún modelo alternativo aceptó el cambio en sesión ${sessionID}; la campaña queda en pausa`)
      return { switched: false, exhausted: true }
    } finally {
      episode.locked = false
    }
  }

  private async currentModelOf(sessionID: string): Promise<ModelRefInput | undefined> {
    try {
      const session = asRecord(await this.deps.sessions.get(sessionID))
      const model = asRecord(session.model)
      const providerID = typeof model.providerID === "string" ? model.providerID : ""
      const id = typeof model.id === "string" ? model.id : ""
      if (providerID && id) return { providerID, id }
    } catch (err) {
      fallbackLog.debug(`no pude leer el modelo actual de la sesión ${sessionID}`, errorMessage(err))
    }
    return undefined
  }

  private async candidatesExcluding(sessionID: string, tried: string[], failureLabel?: string, failedProvider?: string): Promise<FallbackCandidate[]> {
    const excludeRefs = tried.map((key) => parseModelRef(key)).filter((ref): ref is ModelRefInput => Boolean(ref))
    const ranked = rankFallbackModels(await this.discoverCatalog(sessionID))
    const ordered: FallbackCandidate[] = []
    const seen = new Set<string>(tried)
    for (const ref of this.deps.configuredChain ?? []) {
      const key = modelKey(ref)
      if (seen.has(key)) continue
      seen.add(key)
      const catalogMatch = ranked.find((candidate) => modelKey(candidate) === key)
      ordered.push(catalogMatch ?? { providerID: ref.providerID, id: ref.id, multimodalScore: 0, contextLimit: 0, costTotal: 0, free: true })
    }
    const providerScoped = Boolean(failureLabel && (failureLabel.includes("free-limit") || failureLabel.includes("quota") || failureLabel === "quota-or-rate-limit" || failureLabel === "auth" || failureLabel.includes("auth")))
    const rankedOrdered = providerScoped && failedProvider
      ? [...ranked.filter((candidate) => candidate.providerID !== failedProvider), ...ranked.filter((candidate) => candidate.providerID === failedProvider)]
      : ranked
    if (providerScoped && failedProvider) fallbackLog.debug(`fallo de proveedor (${failureLabel}) en ${failedProvider}: pruebo primero otros proveedores antes que seguir en ${failedProvider}`)
    for (const candidate of rankedOrdered) {
      const key = modelKey(candidate)
      if (seen.has(key)) continue
      seen.add(key)
      ordered.push(candidate)
    }
    return ordered.filter((candidate) => !excludeRefs.some((ref) => modelKey(ref) === modelKey(candidate)))
  }

  private async discoverCatalog(sessionID: string): Promise<unknown[]> {
    let host: any
    try {
      host = await this.deps.hosts.ensure()
    } catch (err) {
      fallbackLog.warn("sin host para descubrir modelos de fallback", errorMessage(err))
      return []
    }
    const directory = this.directoryOf(sessionID)
    const attempts: Array<() => Promise<unknown>> = [
      () => host.model.list(),
      () => host.model.list({ types: ["chat"] }),
      ...(directory ? [() => host.model.list({ location: { directory }, types: ["chat"] }), () => host.model.list({ location: { directory } })] : []),
    ]
    const merged: unknown[] = []
    const seen = new Set<string>()
    for (const attempt of attempts) {
      try {
        const out = asRecord(await attempt())
        const data = Array.isArray(out.data) ? out.data : []
        for (const model of data) {
          const candidate = candidateFromModel(model)
          const key = candidate ? modelKey(candidate) : JSON.stringify(model).slice(0, 120)
          if (seen.has(key)) continue
          seen.add(key)
          merged.push(model)
        }
        if (merged.length > 0) break
      } catch (err) {
        fallbackLog.debug("una vía de descubrimiento de modelos falló; pruebo la siguiente", errorMessage(err))
      }
    }
    fallbackLog.debug(`catálogo para fallback en sesión ${sessionID}: ${merged.length} modelo(s)`)
    return merged
  }

  private directoryOf(sessionID: string): string | undefined {
    try {
      const campaign = this.deps.campaigns?.findBySessionID(sessionID)
      if (campaign?.workspaceDir) return campaign.workspaceDir
    } catch (err) {
      fallbackLog.debug(`no pude localizar la carpeta de la campaña ${sessionID} para buscar modelos`, errorMessage(err))
    }
    return undefined
  }
}
