import { Fragment, useEffect, useMemo, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type DragEvent as ReactDragEvent, type ReactNode } from "react"
import { Check, FileText, Loader2, LogIn, Mic, MicOff, Paperclip, SendHorizonal, Square, X } from "lucide-react"
import { Banner, EmptyState } from "../../components/primitives"
import { useI18n, type Dict } from "../../i18n"
import { medfex } from "../../services"
import { createLogger, errorMessage } from "../../services/logger"
import type { AppNotification, AppResource, Campaign, CampaignReply, Draft, HostingPlatformId, LandingSite } from "../../types/promotion"
import type { ActivityPhase, PermissionRequestDTO, VisibleChatMessage } from "../../types/backend"
import { parseChatSegments, type LoginSpec } from "./loginBlock"

const chatLog = createLogger("chat")

interface ChatMessage extends VisibleChatMessage {}
interface ActivityState { phase: ActivityPhase; tool?: string; startedAt: number }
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

function renderText(text: string): ReactNode {
  return text.split(/(https?:\/\/[^\s)]+)/g).map((part, i) =>
    /^https?:\/\//.test(part)
      ? <a key={i} href={part} target="_blank" rel="noreferrer">{part}</a>
      : <Fragment key={i}>{part}</Fragment>,
  )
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
      const popup = window.open(url, "_blank", "noopener")
      if (!popup) throw new Error("el navegador bloqueó la ventana de acceso")
      setOpened(true)
    } catch (e) {
      chatLog.error("no se pudo abrir la página de inicio de sesión desde la tarjeta del chat", errorMessage(e))
      setLocalError(spec.url ?? t.loginOpenError)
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

function friendlyAgentError(message: ChatMessage, t: Dict): string {
  const code = (message.errorCode ?? "").toLowerCase()
  if (/(free-limit|quota|usage limit|rate.?limit|429)/.test(code) || /(free usage limit|quota|rate limit)/i.test(message.errorMessage ?? "")) return t.agentErrorQuota
  if (/(unauth|auth|401|403|api.?key|credential)/.test(code)) return t.agentErrorAuth
  const detail = (message.errorMessage ?? "").trim()
  return detail ? `${t.agentErrorGeneric} ${detail.slice(0, 220)}` : t.agentErrorGeneric
}

function MessageBubble({ campaign, message, t }: { campaign: Campaign; message: ChatMessage; t: Dict }) {
  if (message.kind === "error") {
    return (
      <div className="msg msg-assistant">
        <div className="update-card update-card-warn" role="alert">
          <span className="update-icon update-icon-warn"><X size={14} /></span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 600 }}>{t.agentStoppedTitle}</div>
            <div className="muted" style={{ fontSize: 13, marginTop: 2, whiteSpace: "pre-wrap" }}>{friendlyAgentError(message, t)}</div>
          </div>
        </div>
        <div className="msg-meta">{t.promoterLabel}</div>
      </div>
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
          : <div key={i} className="bubble">{renderText(segment.text)}</div>,
      )}
      <div className="msg-meta">{message.role === "user" ? t.youLabel : t.promoterLabel}</div>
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

export default function CampaignChat({ campaign, refreshSignal = 0 }: { campaign: Campaign; refreshSignal?: number }) {
  const sessionID = campaign.sessionID
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [streaming, setStreaming] = useState("")
  const [busy, setBusy] = useState(false)
  const [activity, setActivity] = useState<ActivityState | null>(null)
  const [nowTs, setNowTs] = useState(() => Date.now())
  const activityRef = useRef<ActivityState | null>(null)
  const refreshSignalRef = useRef(refreshSignal)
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
  const recognitionRef = useRef<any>(null)
  const [listening, setListening] = useState(false)
  const { t } = useI18n()
  const sttSupported = useMemo(() => typeof window !== "undefined" && Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition), [])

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
  }

  async function reloadMessages() {
    if (!sessionID) return
    try {
      const res = await medfex.sessions.messages(sessionID)
      const mapped = (Array.isArray(res?.data) ? res.data : []).filter((m) => m && (m.text?.trim() || m.images?.length || m.kind === "error"))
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
      const nextActivity = activityFromEvent(type, data)
      if (nextActivity) {
        markActivity(nextActivity.phase, nextActivity.tool)
        chatLog.debug(`actividad en sesión ${sessionID}: fase=${nextActivity.phase}${nextActivity.tool ? ` herramienta=${nextActivity.tool}` : ""} (sin mostrar detalle a la persona)`)
      }
    }).then((fn) => { if (cancelled) fn(); else unlisten = fn }).catch((e) => chatLog.warn("no se pudo suscribir a eventos del chat; sigo refrescando mensajes cada 5s", errorMessage(e)))
    return () => { chatLog.debug(`desuscribiendo el chat de la sesión ${sessionID}`); cancelled = true; clearInterval(progressTimer); clearInterval(messageTimer); unlisten?.() }
  }, [sessionID, campaign.id])

  useEffect(() => {
    if (refreshSignalRef.current === refreshSignal) return
    refreshSignalRef.current = refreshSignal
    chatLog.info(`actualizando el chat de la campaña ${campaign.id} a petición de la persona`)
    void reloadMessages()
    void reloadPermissions()
    void reloadProgress()
  }, [refreshSignal, campaign.id])

  useEffect(() => {
    if (!busy) return
    const timer = setInterval(() => setNowTs(Date.now()), 1_000)
    return () => clearInterval(timer)
  }, [busy])

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop()
      } catch (e) {
        chatLog.debug("no se pudo parar el dictado al salir del chat", errorMessage(e))
      }
      recognitionRef.current = null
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

  const timeline = useMemo(() => {
    type Item = { sortTs: number; order: number; message?: ChatMessage; progress?: ProgressItem }
    const items: Item[] = [
      ...messages.map((m, i) => ({ sortTs: m.ts, order: i, message: m })),
      ...progressItems.map((p, i) => ({ sortTs: p.ts, order: 10_000 + i, progress: p })),
    ]
    return items.sort((a, b) => (a.sortTs - b.sortTs) || (a.order - b.order))
  }, [messages, progressItems])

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

  function toggleMic() {
    if (listening) { chatLog.info("dictado por voz parado en el chat"); recognitionRef.current?.stop(); setListening(false); return }
    const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!Ctor) { chatLog.warn("STT no disponible en este webview/navegador (chat)"); return }
    chatLog.info("dictado por voz iniciado en el chat (es-ES)")
    const rec = new Ctor()
    rec.lang = "es-ES"
    rec.interimResults = false
    rec.continuous = true
    rec.onresult = (event: any) => {
      let heard = ""
      for (let i = event.resultIndex; i < event.results.length; i++) if (event.results[i].isFinal) heard += event.results[i][0].transcript
      if (heard.trim()) setDraftText((d) => (d ? d.replace(/\s+$/, "") + " " : "") + heard.trim())
    }
    rec.onerror = (event: any) => { chatLog.warn("error de STT en el chat", event?.error ?? "desconocido"); setListening(false) }
    rec.onend = () => setListening(false)
    recognitionRef.current = rec
    try {
      rec.start()
    } catch (e) {
      chatLog.warn("no se pudo iniciar el dictado en el chat", errorMessage(e))
      setListening(false)
      return
    }
    setListening(true)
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

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <div className="chat-scroll" ref={scrollRef} onScroll={onChatScroll} aria-label={t.campaignSections}>
        <div className="chat-col">
          {timeline.map((item) =>
            item.message
              ? <MessageBubble key={item.message.id} campaign={campaign} message={item.message} t={t} />
              : item.progress
                ? <ProgressCard key={item.progress.id} item={item.progress} />
                : null,
          )}
          {streaming && (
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
          {messages.length === 0 && progressItems.length === 0 && !streaming && (
            <EmptyState title={t.agentStarting}><p>{t.agentActivityHint}</p></EmptyState>
          )}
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
            <button className={`btn btn-icon${listening ? " mic-on" : ""}`} onClick={toggleMic} disabled={!sttSupported} aria-label={listening ? t.listeningStop : t.dictationStart} aria-pressed={listening} title={sttSupported ? t.dictationStart : t.sttUnavailable}>
              {listening ? <MicOff size={15} /> : <Mic size={15} />}
            </button>
            <span className="spacer" />
            {busy && (
              <button className="btn btn-sm" onClick={() => void stop()}><Square size={13} /> {t.stop}</button>
            )}
            <button className="btn btn-primary btn-sm" onClick={() => void send()} disabled={!draftText.trim() && attachments.length === 0}>
              <SendHorizonal size={14} /> {t.send}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
