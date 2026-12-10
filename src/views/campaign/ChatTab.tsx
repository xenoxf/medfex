import { useEffect, useMemo, useRef, useState } from "react"
import { Check, Loader2, Mic, MicOff, SendHorizonal, Square, Wrench, X } from "lucide-react"
import { medfex } from "../../services"
import type { Campaign } from "../../types/promotion"
import type { PermissionRequestDTO } from "../../types/backend"

interface ChatMessage { id: string; role: "user" | "assistant"; text: string }
interface Activity { id: string; label: string; at: number }

function textOf(msg: any): string {
  const parts = msg?.parts ?? msg?.info?.parts ?? []
  if (Array.isArray(parts)) {
    const joined = parts.map((p: any) => (typeof p?.text === "string" ? p.text : "")).join("")
    if (joined) return joined
  }
  return String(msg?.text ?? msg?.content ?? "")
}
function roleOf(msg: any): "user" | "assistant" {
  const role = msg?.role ?? msg?.info?.role
  if (role === "user") return "user"
  if (String(msg?.type ?? "").includes("user")) return "user"
  return "assistant"
}

export default function ChatTab({ campaign }: { campaign: Campaign }) {
  const sessionID = campaign.sessionID
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [streaming, setStreaming] = useState("")
  const [busy, setBusy] = useState(false)
  const [activities, setActivities] = useState<Activity[]>([])
  const [permissions, setPermissions] = useState<PermissionRequestDTO[]>([])
  const [draft, setDraft] = useState("")
  const [error, setError] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const recognitionRef = useRef<any>(null)
  const [listening, setListening] = useState(false)
  const sttSupported = useMemo(() => typeof window !== "undefined" && Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition), [])

  async function reloadMessages() {
    if (!sessionID) return
    try {
      const res = await medfex.sessions.messages(sessionID)
      const data = ((res as any)?.data ?? res ?? []) as any[]
      setMessages(data.map((m, i) => ({ id: String(m?.id ?? m?.info?.id ?? i), role: roleOf(m), text: textOf(m) })).filter((m) => m.text.trim()))
    } catch { /* backend aún despertando */ }
  }

  async function reloadPermissions() {
    if (!sessionID) return
    try { setPermissions(await medfex.sessions.pendingPermissions(sessionID)) } catch { /* noop */ }
  }

  useEffect(() => {
    if (!sessionID) return
    void reloadMessages()
    void reloadPermissions()
    let unlisten: (() => void) | undefined
    let cancelled = false
    medfex.sessions.onEvent((envelope) => {
      if (cancelled) return
      const ev = envelope.event
      const data = (ev?.data ?? {}) as Record<string, any>
      if (data.sessionID && data.sessionID !== sessionID) return
      const type = envelope.type || ev?.type || ""
      if (type === "session.text.delta") {
        setBusy(true)
        setStreaming((s) => s + String(data.delta ?? ""))
      } else if (type.includes("tool.called") || type.includes("tool.started") || type === "session.step.started") {
        setBusy(true)
        const label = String(data.tool ?? data.name ?? data.toolName ?? "herramienta")
        setActivities((a) => [...a.slice(-19), { id: `${Date.now()}-${a.length}`, label: `Usó ${label}`, at: Date.now() }])
      } else if (type === "permission.asked") {
        void reloadPermissions()
      } else if (type === "session.idle" || type.includes("execution.succeeded") || type.includes("execution.failed") || type.includes("execution.interrupted")) {
        setBusy(false)
        setStreaming("")
        void reloadMessages()
        void reloadPermissions()
      }
    }).then((fn) => { if (cancelled) fn(); else unlisten = fn }).catch(() => undefined)
    return () => { cancelled = true; unlisten?.() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionID])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })
  }, [messages, streaming, activities])

  async function send() {
    const text = draft.trim()
    if (!text || !sessionID) return
    setError(null)
    setDraft("")
    setBusy(true)
    setActivities((a) => [...a.slice(-19), { id: `u-${Date.now()}`, label: "Mensaje enviado al promoter", at: Date.now() }])
    try {
      await medfex.promotion.sendMessage(campaign.id, text)
      void reloadMessages()
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo enviar")
      setBusy(false)
    }
  }

  async function stop() {
    if (!sessionID) return
    try { await medfex.sessions.interrupt(sessionID) } catch { /* noop */ }
    setBusy(false)
  }

  function toggleMic() {
    if (listening) { recognitionRef.current?.stop(); setListening(false); return }
    const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!Ctor) return
    const rec = new Ctor()
    rec.lang = "es-ES"
    rec.interimResults = false
    rec.continuous = true
    rec.onresult = (event: any) => {
      let t = ""
      for (let i = event.resultIndex; i < event.results.length; i++) if (event.results[i].isFinal) t += event.results[i][0].transcript
      if (t.trim()) setDraft((d) => (d ? d.replace(/\s+$/, "") + " " : "") + t.trim())
    }
    rec.onerror = () => setListening(false)
    rec.onend = () => setListening(false)
    recognitionRef.current = rec
    rec.start()
    setListening(true)
  }

  async function replyPermission(p: PermissionRequestDTO, decision: "once" | "reject") {
    await medfex.sessions.replyPermission(p.sessionID, p.id, decision)
    void reloadPermissions()
  }

  if (!sessionID) {
    return <div className="pad"><div className="empty-note">Esta campaña aún no tiene sesión de agente.</div></div>
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      {permissions.length > 0 && (
        <div style={{ padding: "10px 28px 0" }}>
          {permissions.map((p) => (
            <div key={p.id} className="card" style={{ padding: "10px 14px", marginBottom: 8, borderColor: "var(--warn)", background: "var(--warn-soft)", display: "flex", gap: 10, alignItems: "center" }}>
              <div style={{ flex: 1 }}>
                <strong>El agente pide permiso:</strong> <span className="mono">{p.action}</span> · {(p.resources ?? []).join(", ")}
                {p.message && <div className="muted">{p.message}</div>}
              </div>
              <button className="btn btn-sm btn-primary" onClick={() => void replyPermission(p, "once")}><Check size={13} /> Permitir una vez</button>
              <button className="btn btn-sm" onClick={() => void replyPermission(p, "reject")}><X size={13} /> Rechazar</button>
            </div>
          ))}
        </div>
      )}

      <div className="chat-scroll" ref={scrollRef}>
        <div className="chat-col">
          {activities.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {activities.slice(-6).map((a) => (
                <div key={a.id} className="activity-group"><Wrench size={13} /> {a.label}</div>
              ))}
            </div>
          )}
          {messages.map((m) => (
            <div key={m.id} className={`msg ${m.role === "user" ? "msg-user" : "msg-assistant"}`}>
              <div className="bubble">{m.text}</div>
              <div className="msg-meta">{m.role === "user" ? "Tú" : "Promoter"}</div>
            </div>
          ))}
          {streaming && (
            <div className="msg msg-assistant">
              <div className="bubble">{streaming}</div>
              <div className="msg-meta">Promoter escribiendo…</div>
            </div>
          )}
          {busy && !streaming && (
            <div className="activity-group"><Loader2 size={13} className="spin" /> El agente está trabajando…</div>
          )}
          {messages.length === 0 && !streaming && (
            <div className="empty-note">El promoter está arrancando su primera tanda (investigación, assets, cuentas y publicación). Lo que haga aparecerá aquí en vivo.</div>
          )}
        </div>
      </div>

      {error && <div style={{ padding: "0 28px" }}><div className="card" style={{ padding: "10px 14px", borderColor: "var(--err)", background: "var(--err-soft)", color: "var(--err)" }}>{error}</div></div>}

      <div className="composer-wrap">
        <div className="composer">
          <textarea
            rows={2}
            placeholder="Escribe al promoter… (Enter para enviar, Shift+Enter para salto)"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send() } }}
          />
          <div className="composer-row">
            <button className={`btn btn-icon${listening ? " mic-on" : ""}`} onClick={toggleMic} disabled={!sttSupported} title={sttSupported ? "Dictar por voz" : "STT no disponible en este webview"}>
              {listening ? <MicOff size={15} /> : <Mic size={15} />}
            </button>
            <span className="muted" style={{ fontSize: 12 }}>{listening ? "Escuchando…" : "El agente actúa en autonomía; esto es para dirigirlo."}</span>
            <span className="spacer" />
            {busy && (
              <button className="btn btn-sm" onClick={() => void stop()}><Square size={13} /> Parar</button>
            )}
            <button className="btn btn-primary btn-sm" onClick={() => void send()} disabled={!draft.trim()}>
              <SendHorizonal size={14} /> Enviar
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
