import { Fragment, useEffect, useMemo, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type DragEvent as ReactDragEvent, type ReactNode } from "react"
import { ArrowUp, Bot, Brain, Check, ChevronDown, ChevronRight, FileText, Globe, Image as ImageIcon, Loader2, LogIn, Mic, MicOff, Paperclip, Pencil, Search, Square, Terminal, Video, Wrench, X } from "lucide-react"
import { Banner, ChatMessagesSkeleton, EmptyState } from "../../components/primitives"
import { useI18n, type Dict } from "../../i18n"
import { medfex, sttService, DictationRecorder, dictationCaptureSupported } from "../../services"
import { createLogger, errorMessage } from "../../services/logger"
import type { AppNotification, AppResource, Campaign, CampaignReply, Draft, HostingPlatformId, LandingSite } from "../../types/promotion"
import type { ActivityPhase, ModelOptionDTO, ModelRefDTO, PermissionRequestDTO, SttStatusDTO, VisibleChatMessage } from "../../types/backend"
import { chatTextUrls, parseChatSegments, type LoginSpec } from "./loginBlock"
import ModelSelector from "./ModelSelector"
import { modelOptionKey } from "./modelList"

const chatLog = createLogger("chat")

interface ChatMessage extends VisibleChatMessage {}
interface ActivityState { phase: ActivityPhase; tool?: string; startedAt: number }
interface LiveActivity { key: string; kind: "reasoning" | "tool"; text: string; toolId?: string; toolName?: string; category?: string; status: string; summary?: string; inputDetail?: string; output?: string; startedAt: number }
interface ActivityView { activityKind: "reasoning" | "tool"; text: string; toolName?: string; category?: string; status?: string; summary?: string; inputDetail?: string; output?: string; durationMs?: number; live?: boolean }
interface AccountRow { channelID: string; username: string; email?: string; profileUrl?: string; passwordSet: boolean; createdAt: number }
interface ProgressItem { id: string; ts: number; title: string; body?: string; url?: string; linkLabel?: string; tone: "ok" | "warn" }
interface AttachedFile { name: string; isImage: boolean; base64?: string; content?: string; mime?: string; previewUrl?: string }

const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024
const isTextFile = (name: string) => /\.(md|txt|json|csv|html?|log)$/i.test(name)

async function readChatFile(file: File): Promise<AttachedFile> {
  const isImage = file.type.startsWith("image/")
  if (!isImage && isTextFile(file.name)) {
    return { name: file.name, isImage: false, content: await file.text(), mime: file.type }
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error("no se pudo leer el archivo"))
    reader.readAsDataURL(file)
  })
  return { name: file.name, isImage, base64: dataUrl.split(",")[1], mime: file.type, previewUrl: isImage ? dataUrl : undefined }
}

const HOSTING_PLATFORMS: HostingPlatformId[] = ["netlify", "vercel", "wix"]
const PLATFORM_NAMES: Record<string, string> = { netlify: "Netlify", vercel: "Vercel", wix: "Wix" }

function toolCategoryForEvent(toolName: string | undefined): string {
  const name = (toolName ?? "").toLowerCase()
  if (!name) return "generic"
  if (/(webfetch|websearch|tavily|fetch|search|exa)/.test(name)) return "searching"
  if (/(playwright|browser|computer|click|navigate|snapshot|screenshot)/.test(name)) return "browser"
  if (/(generate.*image|image.*generat|imagen)/.test(name)) return "image"
  if (/(generate.*video|video.*generat|record|grab)/.test(name)) return "video"
  if (name === "read" || /(^|[^a-z])(read|leer|cat)([^a-z]|$)/.test(name)) return "reading"
  if (/(write|edit|guardar|escribir|patch)/.test(name)) return "saving"
  if (/(bash|shell|exec|run|command)/.test(name)) return "running"
  if (/(task|subagent|agent|delegate)/.test(name)) return "subagent"
  return "generic"
}

function relativizePathForDisplay(value: string): string {
  const marker = "/campaigns/"
  const index = value.indexOf(marker)
  if (index < 0) return value
  const rest = value.slice(index + marker.length)
  const slash = rest.indexOf("/")
  return slash >= 0 ? rest.slice(slash + 1) : value
}

function summarizeToolInputForEvent(input: unknown): string {
  if (typeof input === "string") {
    const trimmed = input.trim()
    if (!trimmed) return ""
    try { return summarizeToolInputForEvent(JSON.parse(trimmed)) } catch { return trimmed.replace(/\s+/g, " ").slice(0, 160) }
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) return ""
  const record = input as Record<string, unknown>
  for (const key of ["command", "cmd", "file_path", "filepath", "path", "filename", "file", "url", "query", "pattern", "prompt", "description", "title", "name"]) {
    const value = record[key]
    if (typeof value === "string" && value.trim()) return relativizePathForDisplay(value.trim().replace(/\s+/g, " ")).slice(0, 160)
    if (typeof value === "number" || typeof value === "boolean") return String(value)
  }
  const pairs: string[] = []
  for (const [key, value] of Object.entries(record)) {
    if (pairs.length >= 3) break
    if (typeof value === "string" && value.trim()) pairs.push(`${key}=${value.trim().replace(/\s+/g, " ").slice(0, 60)}`)
    else if (typeof value === "number" || typeof value === "boolean") pairs.push(`${key}=${value}`)
  }
  return pairs.join(" · ")
}

function contentTextOf(content: unknown): string {
  if (!Array.isArray(content)) return ""
  return content.filter((part) => part && typeof part === "object" && (part as Record<string, unknown>).type === "text" && typeof (part as Record<string, unknown>).text === "string").map((part) => String((part as Record<string, unknown>).text)).join("\n").trim()
}

function formatDuration(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return ""
  return `${(ms / 1000).toFixed(1)}s`
}

function toolIconFor(category: string | undefined) {
  if (category === "reading") return FileText
  if (category === "searching") return Search
  if (category === "saving") return Pencil
  if (category === "running") return Terminal
  if (category === "browser") return Globe
  if (category === "image") return ImageIcon
  if (category === "video") return Video
  if (category === "subagent") return Bot
  return Wrench
}

function activityFromEvent(type: string, data: Record<string, any>): ActivityState | null {
  const startedAt = Date.now()
  if (type === "session.execution.started" || type === "session.step.started" || type === "session.step.first-token") return { phase: "thinking", startedAt }
  if (type.startsWith("session.reasoning")) return { phase: "thinking", startedAt }
  if (type.startsWith("session.text")) return { phase: "writing", startedAt }
  if (type.startsWith("session.compaction")) return { phase: "compacting", startedAt }
  if (type === "session.retry.scheduled") return { phase: "retrying", startedAt }
  if (type === "session.model.selected") return { phase: "model", startedAt }
  if (type.startsWith("session.tool")) {
    const toolName = typeof data.name === "string" ? data.name : typeof data.tool === "string" ? data.tool : undefined
    return { phase: "tool", tool: toolCategoryForEvent(toolName), startedAt }
  }
  if (type === "session.step.streamed" || type === "session.step.ended") return { phase: "working", startedAt }
  return null
}

function isTerminalEvent(type: string): boolean {
  return type === "session.idle" || type === "session.execution.succeeded" || type === "session.execution.failed" || type === "session.execution.interrupted"
}

function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = String(totalSeconds % 60).padStart(2, "0")
  return `${minutes}:${seconds}`
}

const INLINE_TOKEN = /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|https?:\/\/[^\s)`]+|>)/g

function renderInlineRich(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = []
  let last = 0
  let key = 0
  for (const match of text.matchAll(INLINE_TOKEN)) {
    const index = match.index ?? 0
    if (index > last) nodes.push(<Fragment key={`${keyPrefix}-t${key++}`}>{text.slice(last, index)}</Fragment>)
    const token = match[0]
    if (token.startsWith("`") && token.endsWith("`") && token.length > 1) {
      nodes.push(<code key={`${keyPrefix}-c${key++}`} className="bubble-code">{token.slice(1, -1)}</code>)
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(<strong key={`${keyPrefix}-b${key++}`}>{token.slice(2, -2)}</strong>)
    } else if (token.startsWith("__") && token.endsWith("__")) {
      nodes.push(<strong key={`${keyPrefix}-b${key++}`}>{token.slice(2, -2)}</strong>)
    } else if (token.startsWith("*") && token.endsWith("*") && token.length > 2) {
      nodes.push(<em key={`${keyPrefix}-i${key++}`}>{token.slice(1, -1)}</em>)
    } else if (token.startsWith("[")) {
      const label = token.slice(1, token.indexOf("]"))
      const url = token.slice(token.indexOf("(") + 1, -1)
      nodes.push(<a key={`${keyPrefix}-a${key++}`} href={url} target="_blank" rel="noreferrer">{label}</a>)
    } else if (token.startsWith("http")) {
      nodes.push(<a key={`${keyPrefix}-u${key++}`} href={token} target="_blank" rel="noreferrer">{token}</a>)
    } else {
      nodes.push(<Fragment key={`${keyPrefix}-x${key++}`}>{token}</Fragment>)
    }
    last = index + token.length
  }
  if (last < text.length) nodes.push(<Fragment key={`${keyPrefix}-e`}>{text.slice(last)}</Fragment>)
  return nodes
}

function renderRichText(text: string): ReactNode {
  const lines = text.split("\n")
  const blocks: ReactNode[] = []
  let paragraph: string[] = []
  let listItems: Array<{ ordered: boolean; text: string }> = []
  let key = 0

  function flushParagraph() {
    if (!paragraph.length) return
    const joined = paragraph.join(" ").trim()
    if (joined) blocks.push(<p key={`p${key++}`} style={{ margin: "0 0 8px" }}>{renderInlineRich(joined, `p${key}`)}</p>)
    paragraph = []
  }
  function flushList() {
    if (!listItems.length) return
    const items = listItems.map((item, i) => <li key={`li${key}-${i}`}>{renderInlineRich(item.text, `li${key}-${i}`)}</li>)
    blocks.push(listItems[0]!.ordered ? <ol key={`ol${key++}`} className="bubble-list">{items}</ol> : <ul key={`ul${key++}`} className="bubble-list">{items}</ul>)
    listItems = []
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const fence = line.match(/^```([a-zA-Z0-9_-]*)\s*$/)
    if (fence) {
      flushParagraph()
      flushList()
      const codeLines: string[] = []
      i++
      while (i < lines.length && !lines[i]!.startsWith("```")) {
        codeLines.push(lines[i]!)
        i++
      }
      blocks.push(
        <div key={`pre${key++}`} className="bubble-prewrap">
          {fence[1] ? <div className="bubble-pre-head">{fence[1]}</div> : null}
          <div className="bubble-pre-lines">{codeLines.map((codeLine, lineIndex) => <div key={lineIndex} className="bubble-code-line"><span className="bubble-code-ln">{lineIndex + 1}</span><span className="bubble-code-text">{codeLine || " "}</span></div>)}</div>
        </div>,
      )
      continue
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/)
    if (heading) {
      flushParagraph()
      flushList()
      const level = heading[1]!.length
      blocks.push(<div key={`h${key++}`} style={{ fontWeight: 700, fontSize: level <= 2 ? 16 : 14.5, margin: "10px 0 5px" }}>{renderInlineRich(heading[2]!, `h${key}`)}</div>)
      continue
    }
    const bullet = line.match(/^\s*[-*+]\s+(.+)$/)
    const numbered = line.match(/^\s*\d+[.)]\s+(.+)$/)
    if (bullet || numbered) {
      flushParagraph()
      listItems.push({ ordered: Boolean(numbered), text: (bullet ?? numbered)![1]! })
      continue
    }
    if (!line.trim()) {
      flushParagraph()
      flushList()
      continue
    }
    flushList()
    paragraph.push(line.trim())
  }
  flushParagraph()
  flushList()
  return <>{blocks}</>
}

function renderText(text: string): ReactNode {
  return renderRichText(text)
}

function urlCardLabel(url: string): { host: string; path: string } {
  try {
    const parsed = new URL(url)
    const host = parsed.hostname.replace(/^www\./, "")
    const path = parsed.pathname === "/" ? "" : parsed.pathname
    return { host, path }
  } catch {
    return { host: url, path: "" }
  }
}

function displayPlatform(platform: string | undefined): string {
  if (!platform) return ""
  return PLATFORM_NAMES[platform.toLowerCase()] ?? platform
}

function LoginCard({ campaign, spec }: { campaign: Campaign; spec: LoginSpec }) {
  const { t } = useI18n()
  const [opened, setOpened] = useState(false)
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const platform = spec.platform?.toLowerCase()
  const platformName = displayPlatform(platform)
  const heading = spec.title ?? (platformName ? t.loginTitleWithPlatform.replace("{platform}", platformName) : t.loginDefaultTitle)
  const reason = spec.reason ?? t.loginDefaultReason

  async function openLogin() {
    setBusy(true)
    setLocalError(null)
    chatLog.info(`la persona va a iniciar sesión${platform ? ` en ${platform}` : ""} desde la tarjeta del chat (campaña ${campaign.id})`)
    try {
      let url = spec.url
      if (platform && HOSTING_PLATFORMS.includes(platform as HostingPlatformId)) {
        const intent = await medfex.promotion.connectIntent(platform as HostingPlatformId)
        url = intent.authUrl
      } else if (!url && platform) {
        const channels = await medfex.promotion.listChannels().catch(() => [])
        url = channels.find((c) => c.id === platform || c.name.toLowerCase() === platform)?.url
      }
      if (!url) throw new Error("sin url de login")
      window.open(url, "_blank", "noopener,noreferrer")
      setOpened(true)
    } catch (e) {
      chatLog.error("no se pudo abrir la página de inicio de sesión desde la tarjeta del chat", errorMessage(e))
      setLocalError(t.loginOpenError)
    } finally {
      setBusy(false)
    }
  }

  async function confirmDone() {
    setBusy(true)
    setLocalError(null)
    const text = t.loginDoneMessage.replace("{platform}", platformName || spec.title || "ese sitio")
    chatLog.info(`la persona confirma que ya inició sesión${platform ? ` en ${platform}` : ""}: avisa al agente en la sesión ${campaign.sessionID ?? "?"}`)
    try {
      await medfex.promotion.sendMessage(campaign.id, text)
      setSent(true)
    } catch (e) {
      chatLog.error("no se pudo avisar al agente de que la sesión ya está iniciada", errorMessage(e))
      setLocalError(e instanceof Error ? e.message : t.sendMessageError)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login-card" role="group" aria-label={heading}>
      <div className="toolbar" style={{ gap: 8 }}>
        <LogIn size={16} style={{ color: "var(--accent)", flexShrink: 0 }} />
        <strong>{heading}</strong>
      </div>
      <p style={{ margin: 0 }}>{reason}</p>
      {localError && <Banner tone="err">{localError}</Banner>}
      {sent ? (
        <div className="toolbar" style={{ color: "var(--ok)", fontWeight: 600, fontSize: 13.5 }}>
          <Check size={15} /> {t.loginSent}
        </div>
      ) : (
        <div className="toolbar">
          <button className="btn btn-primary" onClick={() => void openLogin()} disabled={busy}>
            {busy && !opened ? <Loader2 size={14} className="spin" /> : <LogIn size={14} />} {t.loginOpen}
          </button>
          {opened && (
            <button className="btn" onClick={() => void confirmDone()} disabled={busy}>
              {busy ? <Loader2 size={14} className="spin" /> : <Check size={14} />} {t.loginDone}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function isInterruptedMessage(message: ChatMessage): boolean {
  return /(interrupt|abort)/i.test(message.errorCode ?? "") || /(step interrupted|interrupted|aborted)/i.test(message.errorMessage ?? "")
}

function friendlyAgentError(message: ChatMessage, t: Dict): string {
  if (isInterruptedMessage(message)) return t.agentStoppedByUser
  const code = (message.errorCode ?? "").toLowerCase()
  if (/(free-limit|quota|usage limit|rate.?limit|429)/.test(code) || /(free usage limit|quota|rate limit)/i.test(message.errorMessage ?? "")) return t.agentErrorQuota
  if (/(unauth|auth|401|403|api.?key|credential)/.test(code)) return t.agentErrorAuth
  const detail = (message.errorMessage ?? "").trim()
  return detail ? `${t.agentErrorGeneric} ${detail.slice(0, 220)}` : t.agentErrorGeneric
}

function ActivityBubble({ view, t }: { view: ActivityView; t: Dict }) {
  const [open, setOpen] = useState(false)
  if (view.activityKind === "reasoning") {
    return (
      <div className="msg msg-assistant">
        <div className="agent-activity" style={{ maxWidth: "100%" }}>
          <button type="button" className="agent-activity-head agent-think-head" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
            <Brain size={14} />
            <span style={{ fontWeight: 600 }}>{t.activityReasoningTitle}</span>
            {view.live && view.status === "running" && <Loader2 size={13} className="spin" />}
            <span className="spacer" />
            {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
          {open && <div className="agent-activity-body think-body">{view.text?.trim() ? view.text : t.activityReasoningUnavailable}</div>}
        </div>
      </div>
    )
  }
  const Icon = toolIconFor(view.category)
  const hasBody = Boolean(view.inputDetail || view.output)
  const status = view.status ?? "running"
  return (
    <div className="msg msg-assistant">
      <div className="agent-activity" style={{ maxWidth: "100%" }}>
        <button type="button" className="agent-activity-head" onClick={() => { if (hasBody) setOpen((value) => !value) }} aria-expanded={hasBody ? open : undefined} disabled={!hasBody}>
          <Icon size={14} />
          <span className="mono">{view.toolName ?? "tool"}</span>
          {view.summary && <span className="tool-summary">{view.summary}</span>}
          <span className="spacer" />
          {view.durationMs !== undefined && <span className="tool-duration">{formatDuration(view.durationMs)}</span>}
          <span title={status === "error" ? t.activityStepFailed : undefined} className={`agent-activity-status${status === "completed" ? " agent-activity-status-ok" : status === "error" ? " agent-activity-status-err" : ""}`}>
            {status === "running" ? <Loader2 size={13} className="spin" /> : status === "error" ? <X size={14} /> : <Check size={14} />}
          </span>
          {hasBody && (open ? <ChevronDown size={14} /> : <ChevronRight size={14} />)}
        </button>
        {open && hasBody && (
          <div className="agent-activity-body">
            {view.inputDetail && <><div className="agent-activity-label">{t.activityToolInput}</div><pre>{view.inputDetail}</pre></>}
            {view.output && <><div className="agent-activity-label">{t.activityToolOutput}</div><pre>{view.output}</pre></>}
          </div>
        )}
      </div>
    </div>
  )
}

function ActivityDisclosure({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="activity-run">
      <button type="button" className="activity-run-head" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <Wrench size={14} />
        <span>{label}</span>
      </button>
      {open && children}
    </div>
  )
}

function MessageBubble({ campaign, message, t, existingUrls, locale }: { campaign: Campaign; message: ChatMessage; t: Dict; existingUrls?: Set<string>; locale?: string }) {
  if (message.kind === "error") {
    const interrupted = isInterruptedMessage(message)
    return (
      <div className="msg msg-assistant">
        <div className={interrupted ? "update-card" : "update-card update-card-warn"} role={interrupted ? "status" : "alert"}>
          <span className={interrupted ? "update-icon" : "update-icon update-icon-warn"}>{interrupted ? <Square size={14} /> : <X size={14} />}</span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 600 }}>{interrupted ? t.agentStoppedByUserTitle : t.agentStoppedTitle}</div>
            <div className="muted" style={{ fontSize: 13, marginTop: 2, whiteSpace: "pre-wrap" }}>{friendlyAgentError(message, t)}</div>
          </div>
        </div>
        <div className="msg-meta">{t.promoterLabel}</div>
      </div>
    )
  }
  if (message.kind === "activity") {
    return (
      <ActivityBubble
        t={t}
        view={{
          activityKind: message.activityKind ?? "tool",
          text: message.text,
          toolName: message.toolName,
          category: message.toolCategory,
          status: message.toolStatus,
          summary: message.toolInputSummary,
          inputDetail: message.toolInputDetail,
          output: message.toolOutput,
          durationMs: message.durationMs,
        }}
      />
    )
  }
  const segments = parseChatSegments(message.text)
  return (
    <div className={`msg ${message.role === "user" ? "msg-user" : "msg-assistant"}`}>
      {(message.images ?? []).map((image, i) => (
        <img key={`img-${i}`} className="msg-image" src={image.url} alt={image.name ?? ""} />
      ))}
      {segments.map((segment, i) =>
        segment.kind === "login"
          ? <LoginCard key={i} campaign={campaign} spec={segment.spec} />
          : segment.text.trim() ? <div key={i} className="bubble">{renderText(segment.text)}</div> : null,
      )}
      {message.role === "assistant" && chatTextUrls(message.text).filter((url) => !existingUrls?.has(url)).map((url) => {
        const label = urlCardLabel(url)
        return (
          <a key={url} className="link-card" href={url} target="_blank" rel="noreferrer">
            <Globe size={15} />
            <span className="link-card-main">
              <strong>{label.host}</strong>
              {label.path && <span className="link-card-path">{label.path}</span>}
            </span>
            <span className="link-card-open">{t.visitPage}</span>
          </a>
        )
      })}
      {message.role === "assistant" && (message.turnDurationMs !== undefined || message.endedAt) && (
        <div className="turn-footer">
          {message.turnDurationMs !== undefined && <span>{formatDuration(message.turnDurationMs)}</span>}
          {message.turnDurationMs !== undefined && message.endedAt && <span>·</span>}
          {message.endedAt && <span>{new Date(message.endedAt).toLocaleTimeString(locale ?? "es-ES", { hour: "2-digit", minute: "2-digit" })}</span>}
        </div>
      )}
    </div>
  )
}

function ProgressCard({ item }: { item: ProgressItem }) {
  return (
    <div className="msg msg-assistant">
      <div className={`update-card${item.tone === "warn" ? " update-card-warn" : ""}`} role="status">
        <span className={`update-icon${item.tone === "warn" ? " update-icon-warn" : ""}`}>
          {item.tone === "warn" ? <X size={14} /> : <Check size={14} />}
        </span>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 600 }}>{item.title}</div>
          {item.body && <div className="muted" style={{ fontSize: 13, marginTop: 2, whiteSpace: "pre-wrap" }}>{item.body}</div>}
          {item.url && (
            <a href={item.url} target="_blank" rel="noreferrer" style={{ fontSize: 13, fontWeight: 600, display: "inline-block", marginTop: 4 }}>
              {item.linkLabel ?? item.url}
            </a>
          )}
        </div>
      </div>
    </div>
  )
}

export default function CampaignChat({ campaign }: { campaign: Campaign }) {
  const sessionID = campaign.sessionID
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [streaming, setStreaming] = useState("")
  const [busy, setBusy] = useState(false)
  const [activity, setActivity] = useState<ActivityState | null>(null)
  const [liveActivities, setLiveActivities] = useState<LiveActivity[]>([])
  const [currentModel, setCurrentModel] = useState<ModelRefDTO | undefined>(undefined)
  const [switchingModel, setSwitchingModel] = useState(false)
  const [nowTs, setNowTs] = useState(() => Date.now())
  const activityRef = useRef<ActivityState | null>(null)
  const [permissions, setPermissions] = useState<PermissionRequestDTO[]>([])
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [accounts, setAccounts] = useState<AccountRow[]>([])
  const [landings, setLandings] = useState<LandingSite[]>([])
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const [replies, setReplies] = useState<CampaignReply[]>([])
  const [draftText, setDraftText] = useState("")
  const [attachments, setAttachments] = useState<AttachedFile[]>([])
  const [draggingFiles, setDraggingFiles] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [permissionBusy, setPermissionBusy] = useState<string[]>([])
  const scrollRef = useRef<HTMLDivElement>(null)
  const stickToBottomRef = useRef(true)
  const recorderRef = useRef<DictationRecorder | null>(null)
  const [listening, setListening] = useState(false)
  const [transcribing, setTranscribing] = useState(false)
  const [sttStatus, setSttStatus] = useState<SttStatusDTO | null>(null)
  const { t, locale } = useI18n()
  const captureSupported = useMemo(() => dictationCaptureSupported(), [])
  const [sttCheckFailed, setSttCheckFailed] = useState(false)
  const sttFailedRef = useRef(false)
  const micEnabled = captureSupported && sttStatus?.available !== false && !sttCheckFailed

  useEffect(() => {
    let alive = true
    const load = () => {
      sttService.status()
        .then((status) => { if (alive) { setSttStatus(status); sttFailedRef.current = false; setSttCheckFailed(false) } })
        .catch((err) => { if (alive) { chatLog.warn("no se pudo comprobar el motor de voz local (chat)", errorMessage(err)); sttFailedRef.current = true; setSttCheckFailed(true) } })
    }
    load()
    const onFocus = () => { if (sttFailedRef.current) load() }
    window.addEventListener("focus", onFocus)
    return () => { alive = false; window.removeEventListener("focus", onFocus) }
  }, [])

  function markActivity(nextPhase: ActivityPhase, nextTool?: string) {
    const previous = activityRef.current
    const next: ActivityState = { phase: nextPhase, tool: nextTool, startedAt: previous?.startedAt ?? Date.now() }
    activityRef.current = next
    setActivity(next)
    setBusy(true)
  }

  function clearActivity() {
    activityRef.current = null
    setActivity(null)
    setBusy(false)
    setStreaming("")
    setLiveActivities([])
  }

  function updateLiveActivity(type: string, data: Record<string, any>) {
    const assistantID = typeof data.assistantMessageID === "string" ? data.assistantMessageID : "live"
    if (type.startsWith("session.reasoning")) {
      const key = `${assistantID}:reasoning:${typeof data.ordinal === "number" ? data.ordinal : 0}`
      setLiveActivities((items) => {
        const existing = items.find((item) => item.key === key)
        if (type === "session.reasoning.delta") {
          const delta = typeof data.delta === "string" ? data.delta : ""
          if (!delta) return items
          return existing ? items.map((item) => item.key === key ? { ...item, text: item.text + delta, status: "running" } : item) : [...items, { key, kind: "reasoning", text: delta, status: "running", startedAt: Date.now() }]
        }
        if (type === "session.reasoning.ended") {
          const fullText = typeof data.text === "string" && data.text ? data.text : existing?.text ?? ""
          return existing ? items.map((item) => item.key === key ? { ...item, text: fullText, status: "completed" } : item) : fullText ? [...items, { key, kind: "reasoning", text: fullText, status: "completed", startedAt: Date.now() }] : items
        }
        return existing ? items : [...items, { key, kind: "reasoning", text: "", status: "running", startedAt: Date.now() }]
      })
      return
    }
    if (!type.startsWith("session.tool")) return
    const toolId = typeof data.id === "string" ? data.id : undefined
    if (!toolId) return
    const key = `${assistantID}:tool:${toolId}`
    setLiveActivities((items) => {
      const existing = items.find((item) => item.key === key)
      const toolName = typeof data.name === "string" ? data.name : existing?.toolName
      const category = toolCategoryForEvent(toolName)
      if (type === "session.tool.input.delta") {
        const delta = typeof data.delta === "string" ? data.delta : ""
        if (!delta) return items
        return existing ? items.map((item) => item.key === key ? { ...item, text: item.text + delta, status: "running" } : item) : [...items, { key, kind: "tool", text: delta, toolId, toolName, category, status: "running", startedAt: Date.now() }]
      }
      if (type === "session.tool.input.ended") {
        const fullText = typeof data.text === "string" && data.text ? data.text : existing?.text ?? ""
        const updated: LiveActivity = { key, kind: "tool", text: fullText, toolId, toolName, category, status: "running", summary: summarizeToolInputForEvent(fullText) || existing?.summary, inputDetail: fullText || existing?.inputDetail, output: existing?.output, startedAt: existing?.startedAt ?? Date.now() }
        return existing ? items.map((item) => item.key === key ? updated : item) : [...items, updated]
      }
      if (type === "session.tool.called") {
        const detail = data.input && typeof data.input === "object" ? JSON.stringify(data.input, null, 2) : existing?.inputDetail ?? existing?.text ?? ""
        const updated: LiveActivity = { key, kind: "tool", text: existing?.text ?? "", toolId, toolName, category, status: "running", summary: summarizeToolInputForEvent(data.input) || existing?.summary, inputDetail: detail, output: existing?.output, startedAt: existing?.startedAt ?? Date.now() }
        return existing ? items.map((item) => item.key === key ? updated : item) : [...items, updated]
      }
      if (type === "session.tool.success") {
        const output = contentTextOf(data.content) || existing?.output
        return existing ? items.map((item) => item.key === key ? { ...item, status: "completed", output } : item) : [...items, { key, kind: "tool", text: "", toolId, toolName, category, status: "completed", output, startedAt: Date.now() }]
      }
      if (type === "session.tool.failed") {
        const errorText = typeof data.error?.message === "string" ? data.error.message : contentTextOf(data.content)
        const output = errorText || existing?.output
        return existing ? items.map((item) => item.key === key ? { ...item, status: "error", output } : item) : [...items, { key, kind: "tool", text: "", toolId, toolName, category, status: "error", output, startedAt: Date.now() }]
      }
      return existing ? items : [...items, { key, kind: "tool", text: "", toolId, toolName, category, status: "running", startedAt: Date.now() }]
    })
  }

  async function reloadMessages() {
    if (!sessionID) return
    try {
      const res = await medfex.sessions.messages(sessionID)
      const mapped = (Array.isArray(res?.data) ? res.data : []).filter((m) => m && (m.text?.trim() || m.images?.length || m.kind === "error" || m.kind === "activity"))
      chatLog.debug(`mensajes recargados en sesión ${sessionID}: ${mapped.length} ocupado=${String(res?.busy ?? "?")}`)
      setMessages(mapped)
      if (res?.busy) {
        const phase = res.activityPhase ?? "thinking"
        markActivity(phase, res.activityTool ?? undefined)
      } else if (typeof res?.busy === "boolean") {
        clearActivity()
      }
    } catch (e) { chatLog.warn("mensajes no disponibles (el agente aún está despertando o el backend falló); se conserva lo ya mostrado", errorMessage(e)) }
  }

  async function reloadCurrentModel() {
    if (!sessionID) return
    try {
      const session = await medfex.sessions.get(sessionID)
      const model = (session as { model?: ModelRefDTO } | undefined)?.model
      if (model?.providerID && model?.id) {
        setCurrentModel({ providerID: model.providerID, id: model.id })
        chatLog.debug(`modelo actual de la sesión ${sessionID}: ${model.providerID}/${model.id}`)
      }
    } catch (e) { chatLog.debug("modelo de la sesión no disponible para el selector del chat", errorMessage(e)) }
  }

  async function handleSelectModel(option: ModelOptionDTO): Promise<boolean> {
    if (!sessionID) return false
    const ref: ModelRefDTO = { providerID: option.providerID, id: option.id }
    if (currentModel && modelOptionKey(currentModel) === option.key) {
      chatLog.debug(`la persona eligió en el chat el modelo que ya estaba en uso en sesión ${sessionID}: ${option.key}`)
      return true
    }
    chatLog.info(`cambiando el modelo de la sesión ${sessionID} a ${option.key} a petición de la persona en el chat`)
    setSwitchingModel(true)
    setError(null)
    try {
      await medfex.sessions.switchModel(sessionID, ref)
      setCurrentModel(ref)
      chatLog.info(`modelo cambiado en sesión ${sessionID}: ahora ${option.key}`)
      void reloadCurrentModel()
      return true
    } catch (err) {
      chatLog.error(`no se pudo cambiar el modelo de la sesión ${sessionID} a ${option.key}`, errorMessage(err))
      setError(t.modelSwitchError)
      void reloadCurrentModel()
      return false
    } finally {
      setSwitchingModel(false)
    }
  }

  async function reloadPermissions() {
    if (!sessionID) return
    try {
      const list = await medfex.sessions.pendingPermissions(sessionID)
      chatLog.debug(`permisos pendientes en sesión ${sessionID}: ${list.length}`)
      setPermissions(list)
    } catch (e) { chatLog.debug("permisos pendientes no disponibles", errorMessage(e)) }
  }

  async function reloadProgress() {
    const [draftList, accountList, landingList, notificationList, replyList] = await Promise.allSettled([
      medfex.promotion.listDrafts(campaign.id),
      medfex.promotion.accounts(campaign.id),
      medfex.promotion.landingList(campaign.id),
      medfex.promotion.notifications(campaign.id),
      medfex.promotion.replies(campaign.id),
    ])
    if (draftList.status === "fulfilled") setDrafts(draftList.value)
    else chatLog.warn(`no se pudieron recargar los borradores de la campaña ${campaign.id}; se conserva lo ya mostrado`, errorMessage(draftList.reason))
    if (accountList.status === "fulfilled") setAccounts(accountList.value)
    else chatLog.warn(`no se pudieron recargar las cuentas de la campaña ${campaign.id}; se conserva lo ya mostrado`, errorMessage(accountList.reason))
    if (landingList.status === "fulfilled") setLandings(landingList.value)
    else chatLog.warn(`no se pudieron recargar las landings de la campaña ${campaign.id}; se conserva lo ya mostrado`, errorMessage(landingList.reason))
    if (notificationList.status === "fulfilled") setNotifications(notificationList.value)
    else chatLog.warn(`no se pudieron recargar las notificaciones de la campaña ${campaign.id}; se conserva lo ya mostrado`, errorMessage(notificationList.reason))
    if (replyList.status === "fulfilled") setReplies(replyList.value)
    else chatLog.warn(`no se pudieron recargar los comentarios de la campaña ${campaign.id}; se conserva lo ya mostrado`, errorMessage(replyList.reason))
    chatLog.debug(`progreso recargado en campaña ${campaign.id}: borradores=${draftList.status === "fulfilled" ? draftList.value.length : "?"} cuentas=${accountList.status === "fulfilled" ? accountList.value.length : "?"}`)
  }

  useEffect(() => {
    if (!sessionID) {
      chatLog.warn(`sin sesión en campaña ${campaign.id}: el chat no puede suscribirse a eventos`)
      return
    }
    chatLog.info(`suscribiendo el chat a eventos de la sesión ${sessionID}`)
    void reloadMessages()
    void reloadPermissions()
    void reloadProgress()
    const progressTimer = setInterval(() => { void reloadProgress() }, 20_000)
    const messageTimer = setInterval(() => { void reloadMessages(); void reloadPermissions() }, 5_000)
    let unlisten: (() => void) | undefined
    let cancelled = false
    medfex.sessions.onEvent((envelope) => {
      if (cancelled) return
      const ev = envelope.event
      const data = (ev?.data ?? {}) as Record<string, any>
      if (data.sessionID && data.sessionID !== sessionID) return
      const type = envelope.type || ev?.type || ""
      if (!type || type === "backend.connected") return
      if (type !== "session.text.delta" && type !== "session.reasoning.delta" && type !== "session.tool.input.delta") chatLog.debug(`evento ${type} en sesión ${sessionID}`)
      if (type === "session.text.delta") {
        markActivity("writing")
        if (typeof data.delta === "string" && data.delta) setStreaming((current) => current + data.delta)
        return
      }
      if (isTerminalEvent(type)) {
        chatLog.debug(`el agente terminó el turno (${type}) en sesión ${sessionID}`)
        clearActivity()
        void reloadMessages()
        void reloadPermissions()
        void reloadProgress()
        return
      }
      if (type === "permission.asked") {
        void reloadPermissions()
        return
      }
      if (type === "session.model.selected") void reloadCurrentModel()
      if (type.startsWith("session.reasoning") || type.startsWith("session.tool")) updateLiveActivity(type, data)
      const nextActivity = activityFromEvent(type, data)
      if (nextActivity) {
        markActivity(nextActivity.phase, nextActivity.tool)
        chatLog.debug(`actividad en sesión ${sessionID}: fase=${nextActivity.phase}${nextActivity.tool ? ` herramienta=${nextActivity.tool}` : ""} (sin mostrar detalle a la persona)`)
      }
    }).then((fn) => { if (cancelled) fn(); else unlisten = fn }).catch((e) => chatLog.warn("no se pudo suscribir a eventos del chat; sigo refrescando mensajes cada 5s", errorMessage(e)))
    return () => { chatLog.debug(`desuscribiendo el chat de la sesión ${sessionID}`); cancelled = true; clearInterval(progressTimer); clearInterval(messageTimer); unlisten?.() }
  }, [sessionID, campaign.id])

  useEffect(() => {
    void reloadCurrentModel()
  }, [sessionID])

  useEffect(() => {
    if (!busy) return
    const timer = setInterval(() => setNowTs(Date.now()), 1_000)
    return () => clearInterval(timer)
  }, [busy])

  useEffect(() => {
    return () => {
      try {
        recorderRef.current?.cancel()
      } catch (e) {
        chatLog.debug("no se pudo parar el dictado al salir del chat", errorMessage(e))
      }
      recorderRef.current = null
    }
  }, [])

  useEffect(() => {
    const el = scrollRef.current
    if (!el || !stickToBottomRef.current) return
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    el.scrollTo({ top: el.scrollHeight, behavior: reducedMotion ? "auto" : "smooth" })
  }, [messages, streaming, busy, permissions, drafts, accounts, landings, notifications, replies])

  function onChatScroll() {
    const el = scrollRef.current
    if (!el) return
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 140
  }

  const progressItems = useMemo<ProgressItem[]>(() => {
    const items: ProgressItem[] = []
    for (const d of drafts.filter((d) => d.status === "published")) {
      items.push({
        id: `draft:${d.id}`,
        ts: d.updatedAt,
        title: t.publishedLine.replace("{title}", d.title).replace("{channel}", d.channelID),
        url: d.publishedUrl,
        linkLabel: d.publishedUrl ? t.viewPublication : undefined,
        tone: "ok",
      })
    }
    for (const a of accounts) {
      items.push({
        id: `account:${a.channelID}:${a.username}`,
        ts: a.createdAt,
        title: t.accountLine.replace("{channel}", a.channelID).replace("{username}", a.username),
        url: a.profileUrl,
        linkLabel: a.profileUrl ? t.visitPage : undefined,
        tone: "ok",
      })
    }
    for (const l of landings.filter((l) => l.status === "live")) {
      items.push({
        id: `landing:${l.id}`,
        ts: l.updatedAt,
        title: t.landingLiveLine.replace("{platform}", displayPlatform(l.platform)),
        url: l.url,
        linkLabel: l.url ? t.visitPage : undefined,
        tone: "ok",
      })
    }
    for (const n of notifications.filter((n) => n.kind === "blocked")) {
      items.push({
        id: `notification:${n.id}`,
        ts: n.createdAt,
        title: n.channelID ? t.progressBlockedLine.replace("{channel}", n.channelID) : n.title,
        body: n.title === n.channelID ? n.body : `${n.title}${n.body ? ` — ${n.body}` : ""}`,
        tone: "warn",
      })
    }
    for (const r of replies) {
      const replyText = typeof r.text === "string" ? r.text : ""
      items.push({
        id: `reply:${r.id}`,
        ts: r.createdAt,
        title: t.newCommentLine.replace("{channel}", r.channelID),
        body: `${r.author ? `${r.author}: ` : ""}${replyText.length > 220 ? `${replyText.slice(0, 220)}…` : replyText}`,
        url: r.url,
        linkLabel: r.url ? t.viewComment : undefined,
        tone: "ok",
      })
    }
    return items.sort((a, b) => a.ts - b.ts)
  }, [drafts, accounts, landings, notifications, replies, t])

  const persistedActivityKeys = useMemo(() => {
    const keys = new Set<string>()
    for (const m of messages) {
      if (m.kind !== "activity" || !m.partOf) continue
      if (m.activityKind === "reasoning") keys.add(`${m.partOf}:reasoning:${m.ordinal ?? 0}`)
      else if (m.toolId) keys.add(`${m.partOf}:tool:${m.toolId}`)
    }
    return keys
  }, [messages])

  const liveVisible = liveActivities.filter((item) => !persistedActivityKeys.has(item.key) && !(item.kind === "reasoning" && item.status === "completed" && !item.text.trim()))

  const existingUrls = useMemo(() => {
    const urls = new Set<string>()
    for (const item of progressItems) if (item.url) urls.add(item.url)
    return urls
  }, [progressItems])

  const showChatSkeleton = messages.length === 0 && progressItems.length === 0 && !streaming && liveVisible.length === 0

  const timeline = useMemo(() => {
    type Item = { sortTs: number; order: number; message?: ChatMessage; progress?: ProgressItem }
    const items: Item[] = [
      ...messages.map((m, i) => ({ sortTs: m.ts, order: i, message: m })),
      ...progressItems.map((p, i) => ({ sortTs: p.ts, order: 10_000 + i, progress: p })),
    ]
    return items.sort((a, b) => (a.sortTs - b.sortTs) || (a.order - b.order))
  }, [messages, progressItems])

  const timelineGroups = useMemo(() => {
    type Group = { kind: "message"; message: ChatMessage } | { kind: "progress"; progress: ProgressItem } | { kind: "activity"; messages: ChatMessage[] }
    const groups: Group[] = []
    for (const item of timeline) {
      if (item.message?.kind === "activity") {
        const last = groups[groups.length - 1]
        if (last?.kind === "activity") last.messages.push(item.message)
        else groups.push({ kind: "activity", messages: [item.message] })
      } else if (item.message) groups.push({ kind: "message", message: item.message })
      else if (item.progress) groups.push({ kind: "progress", progress: item.progress })
    }
    return groups
  }, [timeline])

  const activityLabel = !activity
    ? t.agentWorking
    : activity.phase === "model"
      ? t.activityModelSwitching
      : activity.phase === "thinking"
      ? t.activityThinking
      : activity.phase === "writing"
        ? t.activityWriting
        : activity.phase === "compacting"
          ? t.activityCompacting
          : activity.phase === "retrying"
            ? t.activityRetrying
            : activity.phase === "tool"
              ? activity.tool === "reading"
                ? t.activityToolReading
                : activity.tool === "searching"
                  ? t.activityToolSearching
                  : activity.tool === "saving"
                    ? t.activityToolSaving
                    : activity.tool === "running"
                      ? t.activityToolRunning
                      : activity.tool === "browser"
                        ? t.activityToolBrowser
                        : activity.tool === "image"
                          ? t.activityToolImage
                          : activity.tool === "video"
                            ? t.activityToolVideo
                            : activity.tool === "subagent"
                              ? t.activityToolSubagent
                              : t.activityToolGeneric
              : t.agentWorking

  async function onAttach(files: File[]) {
    if (!files.length) return
    chatLog.info(`adjuntando ${files.length} archivo(s) al chat: ${files.map((f) => f.name).join(", ")}`)
    setError(null)
    const accepted = files.filter((f) => f.size <= MAX_ATTACHMENT_BYTES)
    if (accepted.length < files.length) {
      chatLog.warn(`archivos demasiado grandes para el chat (máx. 20 MB): ${files.filter((f) => f.size > MAX_ATTACHMENT_BYTES).map((f) => f.name).join(", ")}`)
      setError(t.attachmentTooLarge)
    }
    const settled = await Promise.allSettled(accepted.map(readChatFile))
    const read: AttachedFile[] = []
    const failed: string[] = []
    settled.forEach((result, i) => {
      if (result.status === "fulfilled") read.push(result.value)
      else {
        failed.push(accepted[i]!.name)
        chatLog.warn(`no se pudo leer ${accepted[i]!.name} para adjuntar al chat`, errorMessage(result.reason))
      }
    })
    if (read.length > 0) {
      chatLog.info(`adjuntos listos para enviar al agente: ${read.map((f) => `${f.name} (${f.isImage ? "imagen" : "archivo"})`).join(", ")}`)
      setAttachments((a) => [...a, ...read])
    }
    if (failed.length > 0) setError(t.attachError.replace("{files}", failed.join(", ")))
  }

  function onPaste(e: ReactClipboardEvent<HTMLTextAreaElement>) {
    const files = Array.from(e.clipboardData.files)
    if (!files.length) return
    e.preventDefault()
    chatLog.info(`el usuario pegó ${files.length} archivo(s) en el chat desde el portapapeles: ${files.map((f) => f.name || "(sin nombre)").join(", ")}`)
    void onAttach(files)
  }

  function onComposerDragOver(e: ReactDragEvent<HTMLDivElement>) {
    if (!e.dataTransfer.types.includes("Files")) return
    e.preventDefault()
    e.dataTransfer.dropEffect = "copy"
    if (!draggingFiles) chatLog.debug("archivos arrastrando sobre el composer del chat")
    setDraggingFiles(true)
  }

  function onComposerDragLeave(e: ReactDragEvent<HTMLDivElement>) {
    if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return
    setDraggingFiles(false)
  }

  function onComposerDrop(e: ReactDragEvent<HTMLDivElement>) {
    e.preventDefault()
    setDraggingFiles(false)
    const files = Array.from(e.dataTransfer.files)
    if (!files.length) return
    chatLog.info(`el usuario soltó ${files.length} archivo(s) en el composer del chat: ${files.map((f) => f.name).join(", ")}`)
    void onAttach(files)
  }

  async function send() {
    const text = draftText.trim()
    if ((!text && attachments.length === 0) || !sessionID) return
    const payloadText = text || t.attachmentOnlyText
    const payloadAttachments: AppResource[] = attachments.map((file) =>
      file.isImage && file.base64
        ? { kind: "image", label: file.name, path: file.name, base64: file.base64, mime: file.mime }
        : file.content
          ? { kind: "text", label: file.name, path: file.name, content: file.content }
          : { kind: "file", label: file.name, path: file.name, base64: file.base64, mime: file.mime },
    )
    chatLog.info(`enviando mensaje al agente en sesión ${sessionID}: ${payloadText.length} chars, ${payloadAttachments.length} adjunto(s)`)
    setError(null)
    setDraftText("")
    setAttachments([])
    stickToBottomRef.current = true
    markActivity("thinking")
    try {
      await medfex.promotion.sendMessage(campaign.id, payloadText, payloadAttachments.length ? payloadAttachments : undefined)
      chatLog.info(`mensaje entregado a la sesión ${sessionID}${payloadAttachments.length ? ` con ${payloadAttachments.length} adjunto(s)` : ""}`)
      void reloadMessages()
    } catch (err) {
      chatLog.error("no se pudo enviar el mensaje al agente", errorMessage(err))
      setError(err instanceof Error ? err.message : t.sendMessageError)
      setDraftText((current) => (current ? current : text))
      if (payloadAttachments.length) setAttachments(attachments)
      clearActivity()
    }
  }

  async function stop() {
    if (!sessionID) return
    chatLog.info(`interrumpiendo la ejecución en sesión ${sessionID}`)
    try {
      await medfex.sessions.interrupt(sessionID)
      clearActivity()
    } catch (e) {
      chatLog.warn("falló la interrupción de la sesión; dejo el estado «trabajando» para que se refleje el fallo", errorMessage(e))
      setError(e instanceof Error ? e.message : t.interruptError)
    }
  }

  async function toggleMic() {
    if (transcribing) return
    if (listening) {
      chatLog.info("dictado por voz parado en el chat; transcribiendo con el motor local")
      const recorder = recorderRef.current
      recorderRef.current = null
      setListening(false)
      setTranscribing(true)
      try {
        const heard = recorder ? await recorder.stopAndTranscribe("es") : ""
        if (heard.trim()) setDraftText((d) => (d ? d.replace(/\s+$/, "") + " " : "") + heard.trim())
      } catch (e) {
        chatLog.warn("falló la transcripción del dictado en el chat", errorMessage(e))
        const message = e instanceof Error ? e.message : ""
        setError(/failed to fetch|networkerror|load failed/i.test(message) ? t.sttUnavailable : message || t.sttUnavailable)
      } finally {
        setTranscribing(false)
      }
      return
    }
    try {
      const recorder = new DictationRecorder()
      await recorder.start()
      recorderRef.current = recorder
      setListening(true)
    } catch (e) {
      chatLog.warn("no se pudo abrir el micrófono para dictar en el chat", errorMessage(e))
      setError(t.micPermissionDenied)
    }
  }

  async function replyPermission(p: PermissionRequestDTO, decision: "once" | "reject") {
    if (permissionBusy.includes(p.id)) return
    chatLog.info(`respondiendo permiso ${p.id} (${p.action}) -> ${decision}`)
    setPermissionBusy((busy) => [...busy, p.id])
    setError(null)
    try {
      await medfex.sessions.replyPermission(p.sessionID, p.id, decision)
      void reloadPermissions()
    } catch (err) {
      chatLog.error(`no se pudo responder el permiso ${p.id}`, errorMessage(err))
      setError(err instanceof Error ? err.message : t.permissionError)
    } finally {
      setPermissionBusy((busy) => busy.filter((id) => id !== p.id))
    }
  }

  if (!sessionID) {
    return (
      <div className="pad">
        <EmptyState title={t.chatNoSession}>
          <p>{t.agentActivityHint}</p>
        </EmptyState>
      </div>
    )
  }

  const renderLiveActivity = (item: LiveActivity) => (
    <ActivityBubble
      key={item.key}
      t={t}
      view={{
        activityKind: item.kind,
        text: item.text,
        toolName: item.toolName,
        category: item.category,
        status: item.status,
        summary: item.summary || (item.kind === "tool" && item.text ? summarizeToolInputForEvent(item.text) : undefined),
        inputDetail: item.inputDetail || (item.kind === "tool" && item.text ? item.text : undefined),
        output: item.output,
        live: true,
      }}
    />
  )

  const streamingTrimmed = streaming.trim()
  const streamingPersisted = streamingTrimmed.length > 0 && messages.some((m) => {
    if (m.role !== "assistant" || m.kind === "activity" || m.kind === "error") return false
    const persisted = (m.text ?? "").trim()
    return persisted.length > 0 && (persisted === streamingTrimmed || streamingTrimmed.startsWith(persisted) || persisted.startsWith(streamingTrimmed))
  })

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <div className="chat-scroll" ref={scrollRef} onScroll={onChatScroll} aria-label={t.campaignSections} aria-busy={showChatSkeleton || undefined}>
        <div className="chat-col">
          {showChatSkeleton && (
            <div role="status" aria-label={t.chatLoading} aria-busy="true">
              <ChatMessagesSkeleton />
            </div>
          )}
          {timelineGroups.map((group) =>
            group.kind === "activity" && group.messages.length > 1
              ? (
                <ActivityDisclosure key={`activity-${group.messages[0]!.id}`} label={t.activityGroupTitle.replace("{count}", String(group.messages.length))}>
                  {group.messages.map((m) => <MessageBubble key={m.id} campaign={campaign} message={m} t={t} existingUrls={existingUrls} locale={locale} />)}
                </ActivityDisclosure>
              )
              : group.kind === "activity"
                ? <MessageBubble key={group.messages[0]!.id} campaign={campaign} message={group.messages[0]!} t={t} existingUrls={existingUrls} locale={locale} />
                : group.kind === "message"
                  ? <MessageBubble key={group.message.id} campaign={campaign} message={group.message} t={t} existingUrls={existingUrls} locale={locale} />
                  : <ProgressCard key={group.progress.id} item={group.progress} />,
          )}
          {liveVisible.length > 1 ? (
            <ActivityDisclosure label={t.activityGroupTitle.replace("{count}", String(liveVisible.length))}>
              {liveVisible.map(renderLiveActivity)}
            </ActivityDisclosure>
          ) : liveVisible.map(renderLiveActivity)}
          {streaming && !streamingPersisted && (
            <div className="msg msg-assistant">
              {parseChatSegments(streaming).map((segment, i) =>
                segment.kind === "login"
                  ? <LoginCard key={i} campaign={campaign} spec={segment.spec} />
                  : <div key={i} className="bubble">{renderText(segment.text)}</div>,
              )}
              <div className="msg-meta">{t.promoterTyping}</div>
            </div>
          )}
          {busy && (
            <div className="activity-group" role="status" aria-live="polite">
              <Loader2 size={13} className="spin activity-pulse" />
              <span>{activityLabel}</span>
              {activity && <span className="activity-elapsed">{formatElapsed(nowTs - activity.startedAt)}</span>}
              <span className="muted">{t.busyHint}</span>
            </div>
          )}
          {permissions.map((p) => (
            <div key={p.id} className="permission-card" role="group" aria-label={t.permissionTitle}>
              <strong>{t.permissionTitle}</strong>
              <div className="muted" style={{ fontSize: 13.5 }}>
                {p.message ?? t.permissionFallback}
                {!p.message && (p.resources ?? []).length > 0 && <div className="mono" style={{ marginTop: 4, wordBreak: "break-all" }}>{(p.resources ?? []).join(" · ")}</div>}
              </div>
              <div className="toolbar">
                <button className="btn btn-sm btn-primary" onClick={() => void replyPermission(p, "once")} disabled={permissionBusy.includes(p.id)}>{permissionBusy.includes(p.id) ? <Loader2 size={13} className="spin" /> : <Check size={13} />} {t.allowOnce}</button>
                <button className="btn btn-sm" onClick={() => void replyPermission(p, "reject")} disabled={permissionBusy.includes(p.id)}><X size={13} /> {t.reject}</button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {error && <div style={{ padding: "0 var(--gutter)" }}><Banner tone="err">{error}</Banner></div>}

      <div className="composer-wrap" onDragOver={onComposerDragOver} onDragLeave={onComposerDragLeave} onDrop={onComposerDrop}>
        <div className={`composer${draggingFiles ? " is-dragging" : ""}`}>
          {draggingFiles && <div className="drop-hint">{t.dropFilesHint}</div>}
          <textarea
            rows={2}
            placeholder={t.messagePlaceholder}
            aria-label={t.messageLabel}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            onPaste={onPaste}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send() } }}
          />
          {attachments.length > 0 && (
            <div className="toolbar" style={{ gap: 8, padding: "2px 4px" }}>
              {attachments.map((file, i) => (
                <span key={`${file.name}-${i}`} className="attach-chip">
                  {file.previewUrl
                    ? <img src={file.previewUrl} alt="" style={{ width: 26, height: 26, objectFit: "cover", borderRadius: 5 }} />
                    : <FileText size={13} style={{ color: "var(--text-2)" }} />}
                  <span style={{ maxWidth: 150, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{file.name}</span>
                  <button onClick={() => setAttachments((a) => a.filter((_, j) => j !== i))} title={t.removeFile} aria-label={`${t.removeFile} ${file.name}`}>
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="composer-row">
            <label className="btn btn-icon" style={{ cursor: "pointer" }} title={t.attachFiles} aria-label={t.attachFiles}>
              <Paperclip size={15} />
              <input type="file" multiple hidden onChange={(e) => { const list = e.target.files; e.target.value = ""; if (list?.length) void onAttach(Array.from(list)) }} />
            </label>
            <button className={`btn ${micEnabled || listening || transcribing ? "btn-icon" : "btn-sm"}${listening ? " mic-on" : ""}`} onClick={() => void toggleMic()} disabled={!micEnabled || transcribing} aria-label={transcribing ? t.micTranscribing : listening ? t.listeningStop : t.dictationStart} aria-pressed={listening} title={!captureSupported || sttCheckFailed ? t.sttUnavailable : sttStatus && !sttStatus.available ? t.sttUnavailable : t.dictationStart}>
              {transcribing ? <Loader2 size={15} className="spin" /> : listening ? <MicOff size={15} /> : <Mic size={15} />}
              {!micEnabled && !listening && !transcribing && <span>{t.micUnavailableShort}</span>}
            </button>
            <span className="spacer" />
            <ModelSelector current={currentModel} switching={switchingModel} onSelectModel={handleSelectModel} />
            {busy && (
              <button className="btn btn-sm" onClick={() => void stop()}><Square size={13} /> {t.stop}</button>
            )}
            <button className="send-circle" onClick={() => void send()} disabled={!draftText.trim() && attachments.length === 0} aria-label={t.send} title={t.send}>
              <ArrowUp size={16} />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
