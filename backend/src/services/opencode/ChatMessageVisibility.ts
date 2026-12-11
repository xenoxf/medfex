export interface VisibleChatImage {
  url: string
  name?: string
}

export interface VisibleChatMessage {
  id: string
  role: "user" | "assistant"
  kind: "message" | "error"
  text: string
  ts: number
  images: VisibleChatImage[]
  errorCode?: string
  errorMessage?: string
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
  if (/(playwright|browser|computer|click|navigate|snapshot|screenshot)/.test(name)) return "browser"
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
      if (finish === "error" || finish === "stop" || finish === "length" || finish === "content-filter") return { busy: false }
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
      const text = textFromParts(content)
      const images = [...imagesFromFiles(info.files), ...imagesFromParts(content)]
      const error = errorInfo(info.error ?? rawRecord.error)
      if (text.trim() || images.length > 0) {
        visible.push({ id, role: "assistant", kind: "message", text: text.trim(), ts, images })
      }
      if (error && (info.finish === "error" || !text.trim())) {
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
