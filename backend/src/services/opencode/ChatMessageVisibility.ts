export interface VisibleChatImage {
  url: string
  name?: string
}

export interface VisibleChatMessage {
  id: string
  role: "user" | "assistant"
  kind: "message" | "error" | "activity"
  text: string
  ts: number
  images: VisibleChatImage[]
  errorCode?: string
  errorMessage?: string
  activityKind?: "reasoning" | "tool"
  partOf?: string
  ordinal?: number
  toolId?: string
  toolName?: string
  toolCategory?: string
  toolStatus?: string
  toolInputSummary?: string
  toolInputDetail?: string
  toolOutput?: string
  durationMs?: number
  modelLabel?: string
  turnDurationMs?: number
  endedAt?: number
}

export type ActivityPhase = "thinking" | "writing" | "tool" | "compacting" | "retrying" | "working"

export interface VisibleMessagesResult {
  data: VisibleChatMessage[]
  busy: boolean
  activityPhase?: ActivityPhase
  activityTool?: string
}

type RawRecord = Record<string, any>

const INTERNAL_USER_PATTERNS: RegExp[] = [
  /^Trabaja en la campa[ñn]a [0-9a-f]{8}\./,
  /AUTORIZACI[ÓO]N TOTAL: la instrucci[óo]n inicial/,
  /^Despliega la landing de la campa[ñn]a\b/,
  /^Publica ya el borrador\b/,
  /^REVISI[ÓO]N SEMANAL aut[óo]noma de esta campa[ñn]a:/,
  /^Tu reserva de cola gratuita en .* vence hoy\. Ejecuta el lanzamiento:/,
  /^Repost programado\b[^.\n]*: refresca la publicaci[óo]n/,
  /^Tarea programada de campa[ñn]a: revisa RESUMEN\.md/,
]

export function isInternalUserText(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return false
  if (INTERNAL_USER_PATTERNS.some((pattern) => pattern.test(trimmed))) return true
  return trimmed.includes("LA PERSONA SOLO VE UN CHAT") && trimmed.includes("medfex-login")
}

export function toolCategory(toolName: string | undefined): string {
  const name = (toolName ?? "").toLowerCase()
  if (!name) return "generic"
  if (/(webfetch|websearch|tavily|fetch|search|exa)/.test(name)) return "searching"
  if (/(playwright|browser|computer|cua|click|navigate|snapshot|screenshot)/.test(name)) return "browser"
  if (/(generate.*image|image.*generat|imagen)/.test(name)) return "image"
  if (/(generate.*video|video.*generat|record|grab)/.test(name)) return "video"
  if (/(^|[^a-z])(read|leer|cat)([^a-z]|$)/.test(name) || name === "read") return "reading"
  if (/(write|edit|guardar|escribir|patch)/.test(name)) return "saving"
  if (/(bash|shell|exec|run|command)/.test(name)) return "running"
  if (/(task|subagent|agent|delegate)/.test(name)) return "subagent"
  return "generic"
}

function asRecord(value: unknown): RawRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as RawRecord) : {}
}

const SUMMARY_KEYS = ["command", "cmd", "file_path", "filepath", "path", "filename", "file", "url", "query", "pattern", "prompt", "description", "title", "name"]

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function relativizeSummary(value: string): string {
  const campaignMarker = "/campaigns/"
  const markerIndex = value.indexOf(campaignMarker)
  if (markerIndex >= 0) {
    const rest = value.slice(markerIndex + campaignMarker.length)
    const slash = rest.indexOf("/")
    if (slash >= 0) return rest.slice(slash + 1)
  }
  return value
}

function isSensitiveKey(key: string): boolean {
  return /pass(word)?|contrase|secret|token|api[_-]?key|credential/i.test(key)
}

function hasSensitiveContext(record: RawRecord): boolean {
  const context = `${String(record.element ?? "")} ${String(record.description ?? "")} ${String(record.name ?? "")}`
  return /password|contraseña|contrasena/i.test(context)
}

function redactSensitiveInput(record: RawRecord): RawRecord {
  const sensitiveContext = hasSensitiveContext(record)
  const redacted: RawRecord = {}
  for (const [key, value] of Object.entries(record)) {
    redacted[key] = isSensitiveKey(key) || (sensitiveContext && key === "text") ? "••••••" : value
  }
  return redacted
}

export function summarizeToolInput(input: unknown): string {
  if (typeof input === "string") {
    const trimmed = input.trim()
    if (!trimmed) return ""
    try {
      return summarizeToolInput(JSON.parse(trimmed))
    } catch {
      return truncate(trimmed.replace(/\s+/g, " "), 160)
    }
  }
  const record = redactSensitiveInput(asRecord(input))
  for (const key of SUMMARY_KEYS) {
    const value = record[key]
    if (typeof value === "string" && value.trim()) return truncate(relativizeSummary(value.trim().replace(/\s+/g, " ")), 160)
    if (typeof value === "number" || typeof value === "boolean") return String(value)
  }
  const pairs: string[] = []
  for (const [key, value] of Object.entries(record)) {
    if (pairs.length >= 3) break
    if (typeof value === "string" && value.trim()) pairs.push(`${key}=${truncate(value.trim().replace(/\s+/g, " "), 60)}`)
    else if (typeof value === "number" || typeof value === "boolean") pairs.push(`${key}=${value}`)
  }
  return pairs.join(" · ")
}

function toolInputDetailOf(input: unknown): string {
  if (input === undefined || input === null) return ""
  if (typeof input === "string") {
    const trimmed = input.trim()
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return truncate(JSON.stringify(redactSensitiveInput(asRecord(parsed)), null, 2), 3000)
    } catch {}
    return truncate(input, 3000)
  }
  try {
    const record = asRecord(input)
    return truncate(JSON.stringify(Object.keys(record).length ? redactSensitiveInput(record) : input, null, 2), 3000)
  } catch {
    return ""
  }
}

function toolOutputOf(state: RawRecord): string {
  const errorText = typeof state.error === "string" ? state.error.trim() : ""
  const content = state.content
  if (!Array.isArray(content)) return truncate(errorText, 6000)
  const text = content
    .filter((part) => asRecord(part).type === "text" && typeof asRecord(part).text === "string")
    .map((part) => String(asRecord(part).text))
    .join("\n")
    .trim()
  return truncate([errorText, text].filter((part) => part.length > 0).join("\n"), 6000)
}

function toolStatusOf(state: RawRecord): string {
  const status = String(state.status ?? "").toLowerCase()
  if (status === "completed") return "completed"
  if (status === "error") return "error"
  return "running"
}

function durationOf(part: RawRecord): number | undefined {
  const time = asRecord(part.time)
  if (typeof time.created === "number" && typeof time.completed === "number" && time.completed >= time.created) return time.completed - time.created
  return undefined
}

function textFromParts(parts: unknown): string {
  if (!Array.isArray(parts)) return ""
  return parts
    .filter((part) => asRecord(part).type === "text" && typeof asRecord(part).text === "string")
    .map((part) => String(asRecord(part).text))
    .join("\n")
    .trim()
}

function imagesFromFiles(files: unknown): VisibleChatImage[] {
  if (!Array.isArray(files)) return []
  const images: VisibleChatImage[] = []
  for (const file of files) {
    const record = asRecord(file)
    const mime = String(record.mime ?? "")
    if (!mime.startsWith("image/")) continue
    const raw = String(record.data ?? record.url ?? "")
    if (!raw) continue
    const url = raw.startsWith("data:") || raw.startsWith("http") ? raw : `data:${mime};base64,${raw}`
    const name = typeof record.name === "string" ? record.name : typeof record.filename === "string" ? record.filename : undefined
    images.push(name ? { url, name } : { url })
  }
  return images
}

function imagesFromParts(parts: unknown): VisibleChatImage[] {
  if (!Array.isArray(parts)) return []
  const images: VisibleChatImage[] = []
  for (const part of parts) {
    const record = asRecord(part)
    if (record.type !== "file") continue
    const mime = String(record.mime ?? "")
    const url = String(record.url ?? record.source?.uri ?? "")
    const dataUrl = url.startsWith("data:") ? url : typeof record.data === "string" && record.data.startsWith("data:") ? record.data : ""
    const imageUrl = mime.startsWith("image/") || dataUrl.startsWith("data:image") ? dataUrl || url : ""
    if (imageUrl) images.push(typeof record.filename === "string" ? { url: imageUrl, name: record.filename } : { url: imageUrl })
  }
  return images
}

function errorInfo(error: unknown): { code: string; message: string } | undefined {
  const record = asRecord(error)
  const message = typeof record.message === "string" ? record.message.trim() : ""
  if (!message) return undefined
  const code = typeof record.type === "string" ? record.type : typeof record.code === "string" ? record.code : "error"
  return { code, message: message.slice(0, 400) }
}

function isInternalMetadata(metadata: unknown): boolean {
  const record = asRecord(metadata)
  return record.medfexInternal === true || record.internal === true || record.origin === "medfex-internal"
}

function deriveBusy(infos: RawRecord[]): { busy: boolean; activityPhase?: ActivityPhase; activityTool?: string } {
  const sorted = [...infos].sort((a, b) => tsOf(a) - tsOf(b))
  for (let i = sorted.length - 1; i >= 0; i--) {
    const info = sorted[i]!
    const type = String(info.type ?? "").toLowerCase()
    if (type === "idle") return { busy: false }
    if (type === "compaction") {
      if (info.status === "running") return { busy: true, activityPhase: "compacting" }
      if (info.status === "failed") return { busy: false }
      continue
    }
    if (type === "assistant") {
      const finish = typeof info.finish === "string" ? info.finish : ""
      if (finish && finish !== "tool-calls") return { busy: false }
      if (finish === "tool-calls") return { busy: true, activityPhase: "working" }
      const content = Array.isArray(info.content) ? info.content : Array.isArray(info.parts) ? info.parts : []
      for (let j = content.length - 1; j >= 0; j--) {
        const part = asRecord(content[j])
        if (part.type === "tool") return { busy: true, activityPhase: "tool", activityTool: toolCategory(typeof part.name === "string" ? part.name : undefined) }
        if (part.type === "reasoning") return { busy: true, activityPhase: "thinking" }
        if (part.type === "text") return { busy: true, activityPhase: "writing" }
      }
      return { busy: true, activityPhase: "thinking" }
    }
    if (type === "user") return { busy: true, activityPhase: "thinking" }
  }
  return { busy: false }
}

function tsOf(info: RawRecord): number {
  const value = info.time?.created ?? info.createdAt ?? info.timestamp
  return typeof value === "number" && Number.isFinite(value) ? value : 0
}

export function toVisibleChatMessages(rawResponse: unknown): VisibleMessagesResult {
  const responseRecord = asRecord(rawResponse)
  const list = Array.isArray(rawResponse) ? rawResponse : Array.isArray(responseRecord.data) ? responseRecord.data : []
  const infos: RawRecord[] = []
  const visible: VisibleChatMessage[] = []
  let lastErrorMessage = ""
  let lastErrorTs = 0

  for (const [index, raw] of list.entries()) {
    const rawRecord = asRecord(raw)
    const info: RawRecord = asRecord(rawRecord.info ?? rawRecord)
    infos.push(info)
    const type = String(info.type ?? "").toLowerCase()
    const id = String(info.id ?? rawRecord.id ?? index)
    const ts = tsOf(info)
    if (isInternalMetadata(info.metadata)) continue

    if (type === "user" || (!type && String(info.role ?? "").toLowerCase() === "user")) {
      const text = typeof info.text === "string" && info.text.trim() ? info.text : textFromParts(info.parts ?? rawRecord.parts)
      if (isInternalUserText(text)) continue
      const images = [...imagesFromFiles(info.files), ...imagesFromParts(info.parts ?? rawRecord.parts)]
      if (!text.trim() && images.length === 0) continue
      visible.push({ id, role: "user", kind: "message", text: text.trim(), ts, images })
      continue
    }

    if (type === "assistant" || (!type && String(info.role ?? "").toLowerCase() === "assistant")) {
      const content = Array.isArray(info.content) ? info.content : Array.isArray(info.parts) ? info.parts : Array.isArray(rawRecord.parts) ? rawRecord.parts : []
      const images = [...imagesFromFiles(info.files), ...imagesFromParts(content)]
      const error = errorInfo(info.error ?? rawRecord.error)
      let reasoningOrdinal = 0
      let emittedText = false
      const localEntries: VisibleChatMessage[] = []
      for (const [partIndex, rawPart] of content.entries()) {
        const part = asRecord(rawPart)
        if (part.type === "text" && typeof part.text === "string" && part.text.trim()) {
          localEntries.push({ id: `${id}#${partIndex}`, role: "assistant", kind: "message", text: part.text.trim(), ts, images: emittedText ? [] : images })
          emittedText = true
          continue
        }
        if (part.type === "reasoning") {
          const reasoningText = typeof part.text === "string" ? part.text.trim() : ""
          const hasEncryptedDetail = Array.isArray(asRecord(part.native).reasoningDetails) && asRecord(part.native).reasoningDetails.length > 0
          if (reasoningText || hasEncryptedDetail) {
            localEntries.push({ id: `${id}#${partIndex}`, role: "assistant", kind: "activity", activityKind: "reasoning", partOf: id, ordinal: reasoningOrdinal, text: truncate(reasoningText, 20000), ts, images: [] })
            reasoningOrdinal++
          }
          continue
        }
        if (part.type === "tool") {
          const state = asRecord(part.state)
          const toolName = typeof part.name === "string" ? part.name : "tool"
          const durationMs = durationOf(part)
          localEntries.push({
            id: `${id}#${partIndex}`,
            role: "assistant",
            kind: "activity",
            activityKind: "tool",
            partOf: id,
            toolId: typeof part.id === "string" ? part.id : undefined,
            toolName,
            toolCategory: toolCategory(toolName),
            toolStatus: toolStatusOf(state),
            toolInputSummary: summarizeToolInput(state.input),
            toolInputDetail: toolInputDetailOf(state.input),
            toolOutput: toolOutputOf(state),
            ...(durationMs !== undefined ? { durationMs } : {}),
            text: "",
            ts,
            images: [],
          })
        }
      }
      if (!emittedText && images.length > 0) {
        visible.push({ id, role: "assistant", kind: "message", text: "", ts, images })
      }
      const lastTextEntry = [...localEntries].reverse().find((entry) => entry.kind === "message")
      if (lastTextEntry) {
        const modelRecord = asRecord(info.model)
        if (typeof modelRecord.id === "string" && modelRecord.id) lastTextEntry.modelLabel = modelRecord.id
        const createdAt = asRecord(info.time).created
        const completedAt = asRecord(info.time).completed
        if (typeof createdAt === "number" && typeof completedAt === "number" && completedAt >= createdAt) lastTextEntry.turnDurationMs = completedAt - createdAt
        if (typeof completedAt === "number") lastTextEntry.endedAt = completedAt
      }
      visible.push(...localEntries)
      if (error && (info.finish === "error" || !emittedText)) {
        if (!(error.message === lastErrorMessage && Math.abs(ts - lastErrorTs) < 10_000)) {
          visible.push({ id: `${id}-error`, role: "assistant", kind: "error", text: "", ts, images: [], errorCode: error.code, errorMessage: error.message })
        }
        lastErrorMessage = error.message
        lastErrorTs = ts
      }
      continue
    }

    if (type === "idle" && info.outcome === "failed") {
      const error = errorInfo(info.error)
      if (!error) continue
      if (error.message === lastErrorMessage && Math.abs(ts - lastErrorTs) < 10_000) continue
      visible.push({ id, role: "assistant", kind: "error", text: "", ts, images: [], errorCode: error.code, errorMessage: error.message })
      lastErrorMessage = error.message
      lastErrorTs = ts
      continue
    }

    if (type === "compaction" && info.status === "failed") {
      const error = errorInfo(info.error)
      visible.push({ id, role: "assistant", kind: "error", text: "", ts, images: [], errorCode: error?.code ?? "compaction-failed", errorMessage: error?.message ?? "compaction failed" })
    }
  }

  const derived = deriveBusy(infos)
  return { data: visible, busy: derived.busy, activityPhase: derived.activityPhase, activityTool: derived.activityTool }
}
