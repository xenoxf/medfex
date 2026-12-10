import { useMemo, useRef, useState } from "react"
import {
  ArrowLeft, FileText, Fingerprint, Image as ImageIcon, Link2, Loader2, Mic, MicOff, Plus,
  Rocket, StickyNote, X,
} from "lucide-react"
import { medfex } from "../services"
import { createLogger, errorMessage } from "../services/logger"
import { useAppStore } from "../store"
import type { AppResource } from "../types/promotion"

/*
  Nueva campaña a pantalla completa (sidebar | esta zona):
  - Prompt grande con voz (STT) o texto.
  - Recursos en MÓDULOS dinámicos (tarjetas): "Identidad", "Imágenes del producto"…,
    se crean/borran libremente; la app aplana cada módulo a recursos que el agente entiende.
    Si el usuario lo pone todo en un solo módulo, también vale: el agente lo interpreta.
*/

interface AttachedFile { name: string; isImage: boolean; base64?: string; content?: string; mime?: string; previewUrl?: string }
interface ResourceModule { id: string; title: string; text: string; files: AttachedFile[] }

const PRESETS = [
  { title: "Identidad", icon: Fingerprint, hint: "Nombre del producto, web, email de contacto, qué hace en una línea…" },
  { title: "Imágenes del producto", icon: ImageIcon, hint: "Adjunta capturas/logo con el botón de abajo, o pega URLs de imágenes…" },
  { title: "Enlaces", icon: Link2, hint: "Web, demo, repo de GitHub, tienda de apps, video…" },
  { title: "Documentos", icon: FileText, hint: "Pega el README/markdown clave o adjunta el archivo…" },
  { title: "Notas sueltas", icon: StickyNote, hint: "Todo lo demás, sin orden: la app lo interpreta…" },
]

const newCampaignLog = createLogger("new-campaign")

const uid = () => Math.random().toString(36).slice(2, 9)
const isTextFile = (name: string) => /\.(md|txt|json|csv|html?|log)$/i.test(name)

async function readFile(file: File): Promise<AttachedFile> {
  const isImage = file.type.startsWith("image/")
  if (!isImage && isTextFile(file.name)) {
    return { name: file.name, isImage: false, content: await file.text(), mime: file.type }
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = reject
    r.readAsDataURL(file)
  })
  return { name: file.name, isImage, base64: dataUrl.split(",")[1], mime: file.type, previewUrl: isImage ? dataUrl : undefined }
}

function extractMeta(allText: string) {
  const urls = allText.match(/https?:\/\/[^\s)"'\]]+/g) ?? []
  const github = urls.find((u) => /github\.com/.test(u))
  const appUrl = urls.find((u) => u !== github)
  const email = allText.match(/[\w.+-]+@[\w-]+\.[\w.]+/)?.[0]
  const nameMatch = allText.match(/(?:nombre|app|producto|name)[:=]\s*([^\n]{2,60})/i)
  return { githubRepo: github, appUrl, contactEmail: email, appName: nameMatch?.[1]?.trim() }
}

export default function NewCampaignView() {
  const setView = useAppStore((s) => s.setView)
  const refreshCampaigns = useAppStore((s) => s.refreshCampaigns)

  const [prompt, setPrompt] = useState("")
  const [autonomous, setAutonomous] = useState(true)
  const [channelsText, setChannelsText] = useState("")
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [modules, setModules] = useState<ResourceModule[]>([
    { id: uid(), title: "Identidad", text: "", files: [] },
  ])

  // --- STT (Web Speech API, con detección de soporte) ---
  const [listening, setListening] = useState(false)
  const recognitionRef = useRef<any>(null)
  const promptRef = useRef(prompt)
  promptRef.current = prompt
  const sttSupported = useMemo(() => typeof window !== "undefined" && Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition), [])

  function toggleMic() {
    if (listening) {
      newCampaignLog.info("dictado por voz parado por la persona")
      recognitionRef.current?.stop()
      setListening(false)
      return
    }
    const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!Ctor) {
      newCampaignLog.warn("STT no disponible en este webview/navegador")
      return
    }
    newCampaignLog.info("dictado por voz iniciado (es-ES)")
    const rec = new Ctor()
    rec.lang = "es-ES"
    rec.interimResults = false
    rec.continuous = true
    rec.onresult = (event: any) => {
      let transcript = ""
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) transcript += event.results[i][0].transcript
      }
      if (transcript.trim()) setPrompt((promptRef.current ? promptRef.current.replace(/\s+$/, "") + " " : "") + transcript.trim())
    }
    rec.onerror = (event: any) => { newCampaignLog.warn("error de STT", event?.error ?? "desconocido"); setListening(false) }
    rec.onend = () => setListening(false)
    recognitionRef.current = rec
    rec.start()
    setListening(true)
  }

  const addModule = (title: string) => setModules((m) => [...m, { id: uid(), title, text: "", files: [] }])
  const updateModule = (id: string, patch: Partial<ResourceModule>) => setModules((m) => m.map((x) => (x.id === id ? { ...x, ...patch } : x)))
  const removeModule = (id: string) => setModules((m) => m.filter((x) => x.id !== id))

  async function onAttach(moduleID: string, fileList: FileList | null) {
    if (!fileList?.length) return
    newCampaignLog.info(`adjuntando ${fileList.length} archivo(s) al módulo ${moduleID}: ${Array.from(fileList).map((f) => f.name).join(", ")}`)
    const read = await Promise.all(Array.from(fileList).map(readFile))
    newCampaignLog.info(`archivos leídos: ${read.map((f) => `${f.name} (${f.isImage ? "imagen" : "texto"})`).join(", ")}`)
    setModules((m) => m.map((x) => (x.id === moduleID ? { ...x, files: [...x.files, ...read] } : x)))
  }

  async function create() {
    setError(null)
    const firstModuleText = modules.map((m) => m.text.trim()).find(Boolean) ?? ""
    const finalPrompt = prompt.trim() || firstModuleText
    if (!finalPrompt) {
      newCampaignLog.warn("crear campaña abortado: prompt vacío")
      setError("Escribe qué quieres promocionar (o dicta el prompt con el micrófono).")
      return
    }
    const resources: AppResource[] = []
    for (const mod of modules) {
      if (mod.text.trim()) {
        resources.push({ kind: /\.md|document/i.test(mod.title) ? "markdown" : "text", label: mod.title, path: `${mod.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.md`, content: mod.text })
      }
      for (const file of mod.files) {
        if (file.isImage && file.base64) resources.push({ kind: "image", label: `${mod.title} · ${file.name}`, path: file.name, base64: file.base64, mime: file.mime })
        else if (file.content) resources.push({ kind: "text", label: `${mod.title} · ${file.name}`, path: file.name, content: file.content })
        else if (file.base64) resources.push({ kind: "file", label: `${mod.title} · ${file.name}`, path: file.name, base64: file.base64, mime: file.mime })
      }
    }
    const meta = extractMeta([prompt, ...modules.map((m) => m.text)].join("\n"))
    const channelIDs = channelsText.split(",").map((s) => s.trim()).filter(Boolean)

    newCampaignLog.info(`creando campaña: prompt=${finalPrompt.length} chars módulos=${modules.length} recursos=${resources.length} canales=${channelIDs.length ? channelIDs.join(",") : "auto"} autónoma=${autonomous} app=${meta.appName ?? "sin nombre"} url=${meta.appUrl ?? "sin url"}`)
    setCreating(true)
    try {
      const campaign = await medfex.promotion.startCampaign({
        prompt: finalPrompt,
        autonomous,
        appName: meta.appName,
        appUrl: meta.appUrl,
        githubRepo: meta.githubRepo,
        contactEmail: meta.contactEmail,
        channelIDs: channelIDs.length ? channelIDs : undefined,
        resources,
      })
      newCampaignLog.info(`campaña creada ${campaign.id} sesión=${campaign.sessionID ?? "pendiente"} workspace=${campaign.workspaceDir}`)
      await refreshCampaigns()
      setView({ kind: "campaign", id: campaign.id })
    } catch (err) {
      newCampaignLog.error("no se pudo crear la campaña", errorMessage(err))
      setError(err instanceof Error ? err.message : "No se pudo crear la campaña")
      setCreating(false)
    }
  }

  const iconFor = (title: string) => PRESETS.find((p) => p.title === title)?.icon ?? StickyNote
  const hintFor = (title: string) => PRESETS.find((p) => p.title === title)?.hint ?? "Escribe libremente: URLs, texto, lo que sea. La app lo interpreta…"

  return (
    <div className="central-scroll">
      <div style={{ maxWidth: 1080, margin: "0 auto", padding: "20px 28px 36px" }}>
        <div className="toolbar" style={{ marginBottom: 6 }}>
          <button className="btn btn-ghost btn-sm" onClick={() => setView({ kind: "board" })}>
            <ArrowLeft size={14} /> Campañas
          </button>
        </div>
        <h1 style={{ fontSize: 24, fontWeight: 600, letterSpacing: "-0.02em", margin: "2px 0 4px" }}>Nueva campaña</h1>
        <p className="muted" style={{ marginTop: 0, maxWidth: 640 }}>
          Di lo que quieres promocionar y dale material al agente en módulos. Sin campos obligatorios: si lo pones todo en un módulo, la app lo entiende igual.
        </p>

        {/* Prompt principal con STT */}
        <section className="card" style={{ padding: 14, marginTop: 16 }}>
          <label className="field-label" htmlFor="prompt">Qué quieres promocionar</label>
          <textarea
            id="prompt"
            className="textarea"
            rows={3}
            style={{ fontSize: 16, border: 0, boxShadow: "none", padding: 2 }}
            placeholder="Ej.: Quiero que promociones mi app…"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
          <div className="toolbar" style={{ marginTop: 4 }}>
            <button
              className={`btn btn-sm${listening ? " mic-on" : ""}`}
              onClick={toggleMic}
              disabled={!sttSupported}
              title={sttSupported ? (listening ? "Parar de escuchar" : "Dictar por voz") : "STT no disponible en este webview"}
            >
              {listening ? <MicOff size={14} /> : <Mic size={14} />}
              {listening ? "Escuchando… toca para parar" : sttSupported ? "Dictar" : "Voz no disponible aquí"}
            </button>
            <span className="spacer" />
            <label className="toolbar" style={{ gap: 7, fontSize: 13, cursor: "pointer" }}>
              <input type="checkbox" checked={autonomous} onChange={(e) => setAutonomous(e.target.checked)} style={{ accentColor: "var(--accent)", width: 16, height: 16 }} />
              Campaña autónoma <span className="muted">(recomendado: sin aprobación por borrador)</span>
            </label>
          </div>
        </section>

        {/* Módulos de recursos */}
        <div className="toolbar" style={{ marginTop: 22, marginBottom: 10 }}>
          <span className="section-title">Recursos en módulos</span>
          <span className="spacer" />
          {PRESETS.map((p) => (
            <button key={p.title} className="btn btn-sm" onClick={() => addModule(p.title)} disabled={modules.some((m) => m.title === p.title)}>
              <Plus size={13} /> {p.title}
            </button>
          ))}
          <button className="btn btn-sm" onClick={() => addModule(`Módulo ${modules.length + 1}`)}>
            <Plus size={13} /> Módulo libre
          </button>
        </div>

        <div className="modules-grid">
          {modules.map((mod) => {
            const Icon = mod.files.some((f) => f.isImage) ? ImageIcon : iconFor(mod.title)
            return (
              <article key={mod.id} className="card module-card">
                <header className="module-head">
                  <Icon size={15} style={{ color: "var(--accent)", flexShrink: 0 }} />
                  <input
                    className="module-title"
                    value={mod.title}
                    onChange={(e) => updateModule(mod.id, { title: e.target.value })}
                    aria-label="Título del módulo"
                  />
                  <button className="btn btn-ghost btn-sm btn-icon" onClick={() => removeModule(mod.id)} title="Quitar módulo" disabled={modules.length === 1}>
                    <X size={14} />
                  </button>
                </header>
                <div className="module-body">
                  <textarea
                    className="textarea"
                    rows={4}
                    placeholder={hintFor(mod.title)}
                    value={mod.text}
                    onChange={(e) => updateModule(mod.id, { text: e.target.value })}
                  />
                  {mod.files.length > 0 && (
                    <div className="toolbar" style={{ gap: 8 }}>
                      {mod.files.map((f, i) => (
                        <span key={`${f.name}-${i}`} className="attach-chip">
                          {f.previewUrl
                            ? <img src={f.previewUrl} alt="" style={{ width: 26, height: 26, objectFit: "cover", borderRadius: 5 }} />
                            : <FileText size={13} style={{ color: "var(--text-2)" }} />}
                          <span style={{ maxWidth: 150, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</span>
                          <button onClick={() => updateModule(mod.id, { files: mod.files.filter((_, j) => j !== i) })} title="Quitar">
                            <X size={12} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <div>
                    <label className="btn btn-sm" style={{ cursor: "pointer" }}>
                      <Plus size={13} /> Adjuntar imágenes o archivos
                      <input type="file" multiple hidden onChange={(e) => void onAttach(mod.id, e.target.files)} />
                    </label>
                  </div>
                </div>
              </article>
            )
          })}
        </div>

        <div style={{ marginTop: 18 }}>
          <label className="field-label">Canales concretos (opcional)</label>
          <input
            className="input"
            placeholder="Vacío = el agente elige. Ej.: product-hunt, devhunt, hacker-news"
            value={channelsText}
            onChange={(e) => setChannelsText(e.target.value)}
          />
        </div>

        {error && (
          <div className="card" style={{ marginTop: 16, padding: "12px 16px", borderColor: "var(--err)", background: "var(--err-soft)", color: "var(--err)" }}>
            {error}
          </div>
        )}

        <div className="toolbar" style={{ marginTop: 22 }}>
          <button className="btn" onClick={() => setView({ kind: "board" })}>Cancelar</button>
          <span className="spacer" />
          <button className="btn btn-primary" style={{ height: 38, padding: "0 18px" }} onClick={() => void create()} disabled={creating}>
            {creating ? <Loader2 size={16} className="spin" /> : <Rocket size={16} />}
            {creating ? "Creando campaña y despertando al agente…" : "Crear campaña y promocionar"}
          </button>
        </div>
      </div>
    </div>
  )
}
