import { useEffect, useMemo, useRef, useState } from "react"
import {
  ArrowLeft, FileText, Fingerprint, Image as ImageIcon, Link2, Loader2, Mic, MicOff, Plus,
  Rocket, StickyNote, Video, X,
} from "lucide-react"
import { Banner } from "../components/primitives"
import { useI18n, type Dict } from "../i18n"
import { medfex, sttService, DictationRecorder, dictationCaptureSupported } from "../services"
import type { SttStatusDTO } from "../types/backend"
import { createLogger, errorMessage } from "../services/logger"
import { useAppStore } from "../store"
import type { AppResource, PromotionCategory, PromotionGoal, WebsiteMode } from "../types/promotion"

interface AttachedFile { name: string; isImage: boolean; isVideo?: boolean; base64?: string; content?: string; mime?: string; previewUrl?: string }
interface ResourceModule { id: string; title: string; text: string; files: AttachedFile[] }

const PRESETS: Array<{ title: string; icon: typeof Fingerprint; labelKey: keyof Dict; hintKey: keyof Dict }> = [
  { title: "Identidad", icon: Fingerprint, labelKey: "presetIdentity", hintKey: "hintIdentity" },
  { title: "Fotos y material", icon: ImageIcon, labelKey: "presetImages", hintKey: "hintImages" },
  { title: "Enlaces", icon: Link2, labelKey: "presetLinks", hintKey: "hintLinks" },
  { title: "Documentos", icon: FileText, labelKey: "presetDocuments", hintKey: "hintDocuments" },
  { title: "Notas sueltas", icon: StickyNote, labelKey: "presetNotes", hintKey: "hintNotes" },
]

const newCampaignLog = createLogger("new-campaign")

const uid = () => Math.random().toString(36).slice(2, 9)
const MAX_RESOURCE_BYTES = 50 * 1024 * 1024
const isTextFile = (name: string) => /\.(md|txt|json|csv|html?|log)$/i.test(name)

async function readFile(file: File): Promise<AttachedFile> {
  const isImage = file.type.startsWith("image/")
  const isVideo = file.type.startsWith("video/")
  if (!isImage && !isVideo && isTextFile(file.name)) {
    return { name: file.name, isImage: false, content: await file.text(), mime: file.type }
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = reject
    r.readAsDataURL(file)
  })
  return { name: file.name, isImage, isVideo, base64: dataUrl.split(",")[1], mime: file.type, previewUrl: isImage ? dataUrl : isVideo ? URL.createObjectURL(file) : undefined }
}

function extractMeta(allText: string) {
  const urls = allText.match(/https?:\/\/[^\s)"'\]]+/g) ?? []
  const github = urls.find((u) => /github\.com/.test(u))
  const targetUrl = urls.find((u) => u !== github)
  const email = allText.match(/[\w.+-]+@[\w-]+\.[\w.]+/)?.[0]
  const nameMatch = allText.match(/(?:nombre|name|producto|negocio|marca|tienda|perfil|app)[:=]\s*([^\n(]{2,60})/i)
  const rawName = (nameMatch?.[1]?.split(",")[0]?.trim() ?? "")
  const nameCut = rawName.length > 40 ? rawName.slice(0, 40) : rawName
  const nameSpace = nameCut.lastIndexOf(" ")
  const targetName = (rawName.length > 40 && nameSpace > 10 ? nameCut.slice(0, nameSpace) : nameCut).trim() || undefined
  const locationMatch = allText.match(/(?:ubicación|ubicacion|zona|location|ciudad)[:=]\s*([^\n]{2,60})/i)
  return { githubRepo: github, targetUrl, contactEmail: email, targetName, location: locationMatch?.[1]?.trim() }
}

export default function NewCampaignView() {
  const setView = useAppStore((s) => s.setView)
  const refreshCampaigns = useAppStore((s) => s.refreshCampaigns)
  const { t } = useI18n()

  const [prompt, setPrompt] = useState("")
  const [categorySel, setCategorySel] = useState<PromotionCategory | "">("")
  const [goalSel, setGoalSel] = useState<PromotionGoal | "">("")
  const [websiteMode, setWebsiteMode] = useState<WebsiteMode>("none")
  const [websiteTouched, setWebsiteTouched] = useState(false)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [modules, setModules] = useState<ResourceModule[]>([
    { id: uid(), title: "Identidad", text: "", files: [] },
  ])

  const [listening, setListening] = useState(false)
  const [transcribing, setTranscribing] = useState(false)
  const [sttStatus, setSttStatus] = useState<SttStatusDTO | null>(null)
  const [sttCheckFailed, setSttCheckFailed] = useState(false)
  const [micError, setMicError] = useState<string | null>(null)
  const recorderRef = useRef<DictationRecorder | null>(null)
  const sttFailedRef = useRef(false)
  const promptRef = useRef(prompt)
  promptRef.current = prompt
  const captureSupported = useMemo(() => dictationCaptureSupported(), [])
  const micEnabled = captureSupported && sttStatus?.available !== false && !sttCheckFailed

  useEffect(() => {
    let alive = true
    const load = () => {
      sttService.status()
        .then((status) => { if (alive) { setSttStatus(status); sttFailedRef.current = false; setSttCheckFailed(false) } })
        .catch((err) => { if (alive) { newCampaignLog.warn("no se pudo comprobar el motor de voz local", errorMessage(err)); sttFailedRef.current = true; setSttCheckFailed(true) } })
    }
    load()
    const onFocus = () => { if (sttFailedRef.current) load() }
    window.addEventListener("focus", onFocus)
    return () => { alive = false; window.removeEventListener("focus", onFocus) }
  }, [])

  async function toggleMic() {
    if (transcribing) return
    if (listening) {
      newCampaignLog.info("dictado por voz parado; transcribiendo con el motor local")
      const recorder = recorderRef.current
      recorderRef.current = null
      setListening(false)
      setTranscribing(true)
      try {
        const transcript = recorder ? await recorder.stopAndTranscribe("es") : ""
        if (transcript.trim()) setPrompt((promptRef.current ? promptRef.current.replace(/\s+$/, "") + " " : "") + transcript.trim())
      } catch (err) {
        newCampaignLog.warn("falló la transcripción del dictado", errorMessage(err))
        const message = err instanceof Error ? err.message : ""
        setMicError(/failed to fetch|networkerror|load failed/i.test(message) ? t.sttUnavailable : message || t.sttUnavailable)
      } finally {
        setTranscribing(false)
      }
      return
    }
    setMicError(null)
    try {
      const recorder = new DictationRecorder()
      await recorder.start()
      recorderRef.current = recorder
      setListening(true)
    } catch (err) {
      newCampaignLog.warn("no se pudo abrir el micrófono para dictar", errorMessage(err))
      setMicError(t.micPermissionDenied)
    }
  }

  useEffect(() => {
    return () => {
      recorderRef.current?.cancel()
      recorderRef.current = null
    }
  }, [])

  const addModule = (title: string) => setModules((m) => [...m, { id: uid(), title, text: "", files: [] }])
  const updateModule = (id: string, patch: Partial<ResourceModule>) => setModules((m) => m.map((x) => (x.id === id ? { ...x, ...patch } : x)))
  const removeModule = (id: string) => setModules((m) => m.filter((x) => x.id !== id))

  async function onAttach(moduleID: string, fileList: FileList | null) {
    if (!fileList?.length) return
    const files = Array.from(fileList)
    newCampaignLog.info(`adjuntando ${files.length} archivo(s) al módulo ${moduleID}: ${files.map((f) => f.name).join(", ")}`)
    setError(null)
    const accepted = files.filter((f) => f.size <= MAX_RESOURCE_BYTES)
    if (accepted.length < files.length) {
      newCampaignLog.warn(`archivos demasiado grandes para los recursos (máx. 50 MB): ${files.filter((f) => f.size > MAX_RESOURCE_BYTES).map((f) => f.name).join(", ")}`)
      setError(t.resourceTooLarge)
    }
    const settled = await Promise.allSettled(accepted.map(readFile))
    const read: AttachedFile[] = []
    const failed: string[] = []
    settled.forEach((result, i) => {
      if (result.status === "fulfilled") read.push(result.value)
      else {
        failed.push(accepted[i]!.name)
        newCampaignLog.warn(`no se pudo leer ${accepted[i]!.name}`, errorMessage(result.reason))
      }
    })
    if (read.length > 0) {
      newCampaignLog.info(`archivos leídos: ${read.map((f) => `${f.name} (${f.isImage ? "imagen" : f.isVideo ? "video" : "texto"})`).join(", ")}`)
      setModules((m) => m.map((x) => (x.id === moduleID ? { ...x, files: [...x.files, ...read] } : x)))
    }
    if (failed.length > 0) setError(t.attachError.replace("{files}", failed.join(", ")))
  }

  async function create() {
    setError(null)
    const firstModuleText = modules.map((m) => m.text.trim()).find(Boolean) ?? ""
    const finalPrompt = prompt.trim() || firstModuleText
    if (!finalPrompt) {
      newCampaignLog.warn("crear campaña abortado: prompt vacío")
      setError(t.promptEmptyError)
      const promptField = document.getElementById("prompt")
      promptField?.scrollIntoView({ block: "center" })
      promptField?.focus({ preventScroll: true })
      return
    }
    const resources: AppResource[] = []
    for (const mod of modules) {
      if (mod.text.trim()) {
        resources.push({ kind: /\.md|document/i.test(mod.title) ? "markdown" : "text", label: mod.title, path: `${mod.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.md`, content: mod.text })
      }
      for (const file of mod.files) {
        if (file.isImage && file.base64) resources.push({ kind: "image", label: `${mod.title} · ${file.name}`, path: file.name, base64: file.base64, mime: file.mime })
        else if (file.isVideo && file.base64) resources.push({ kind: "video", label: `${mod.title} · ${file.name}`, path: file.name, base64: file.base64, mime: file.mime })
        else if (file.content) resources.push({ kind: "text", label: `${mod.title} · ${file.name}`, path: file.name, content: file.content })
        else if (file.base64) resources.push({ kind: "file", label: `${mod.title} · ${file.name}`, path: file.name, base64: file.base64, mime: file.mime })
      }
    }
    const totalBytes = resources.reduce((sum, r) => sum + (r.base64 ? Math.floor(r.base64.length * 3 / 4) : r.content ? r.content.length : 0), 0)
    if (totalBytes > 120 * 1024 * 1024) {
      newCampaignLog.warn(`crear campaña abortado: los adjuntos suman ~${Math.round(totalBytes / 1024 / 1024)} MB (máx. 120 MB en total)`)
      setError(t.resourceTotalTooLarge)
      return
    }
    const meta = extractMeta([prompt, ...modules.map((m) => m.text)].join("\n"))
    const effectiveWebsiteMode: WebsiteMode = websiteTouched ? websiteMode : meta.targetUrl || meta.githubRepo ? "existing" : "none"

    newCampaignLog.info(`creando campaña: prompt=${finalPrompt.length} chars módulos=${modules.length} recursos=${resources.length} canales=auto (los elige el agente) autónoma=true nombre=${meta.targetName ?? "sin nombre"} url=${meta.targetUrl ?? "sin url"} categoría=${categorySel || "auto"} objetivo=${goalSel || "auto"} websiteMode=${effectiveWebsiteMode}`)
    setCreating(true)
    try {
      const campaign = await medfex.promotion.startCampaign({
        prompt: finalPrompt,
        autonomous: true,
        targetName: meta.targetName,
        targetUrl: meta.targetUrl,
        category: categorySel || undefined,
        goal: goalSel || undefined,
        location: meta.location,
        githubRepo: meta.githubRepo,
        contactEmail: meta.contactEmail,
        websiteMode: effectiveWebsiteMode,
        resources,
      })
      newCampaignLog.info(`campaña creada ${campaign.id} sesión=${campaign.sessionID ?? "pendiente"} workspace=${campaign.workspaceDir}`)
      await refreshCampaigns()
      setView({ kind: "campaign", id: campaign.id })
    } catch (err) {
      newCampaignLog.error("no se pudo crear la campaña", errorMessage(err))
      const message = err instanceof Error ? err.message : ""
      setError(/failed to fetch|networkerror|load failed/i.test(message) ? `${t.backendUnavailable} ${t.backendUnavailableHint}` : message || t.createCampaignError)
      setCreating(false)
    }
  }

  const previewMeta = extractMeta([prompt, ...modules.map((m) => m.text)].join("\n"))
  const effectiveWebsiteMode: WebsiteMode = websiteTouched ? websiteMode : previewMeta.targetUrl || previewMeta.githubRepo ? "existing" : "none"
  const categoryOptions: Array<{ value: PromotionCategory | ""; label: string }> = [
    { value: "", label: t.targetKindAuto },
    { value: "product-for-sale", label: t.kindOptProduct },
    { value: "business", label: t.kindOptBusiness },
    { value: "freelance", label: t.kindOptFreelance },
    { value: "professional-services", label: t.kindOptServices },
    { value: "technology", label: t.kindOptTechnology },
    { value: "education", label: t.kindOptEducation },
    { value: "creators", label: t.kindOptCreators },
    { value: "real-estate", label: t.kindOptRealEstate },
    { value: "employment", label: t.kindOptEmployment },
    { value: "events", label: t.kindOptEvents },
    { value: "custom", label: t.kindOptCustom },
  ]
  const goalOptions: Array<{ value: PromotionGoal | ""; label: string }> = [
    { value: "", label: t.goalAuto },
    { value: "clients", label: t.goalOptCustomers },
    { value: "sales", label: t.goalOptSales },
    { value: "freelance-contracts", label: t.goalOptFreelance },
    { value: "employment", label: t.goalOptEmployment },
    { value: "bookings", label: t.goalOptBookings },
    { value: "audience", label: t.goalOptAudience },
    { value: "signups", label: t.goalOptSignups },
    { value: "traffic", label: t.goalOptTraffic },
    { value: "launch", label: t.goalOptLaunch },
    { value: "leads", label: t.goalOptLeads },
    { value: "local-visibility", label: t.goalOptLocal },
    { value: "partners", label: t.goalOptPartners },
    { value: "investors", label: t.goalOptInvestors },
  ]
  const websiteOptions: Array<{ mode: WebsiteMode; label: string; desc: string }> = [
    { mode: "none", label: t.websiteNone, desc: t.websiteNoneDesc },
    { mode: "existing", label: t.websiteExisting, desc: t.websiteExistingDesc },
    { mode: "create", label: t.websiteCreate, desc: t.websiteCreateDesc },
  ]

  const iconFor = (title: string) => PRESETS.find((p) => p.title === title)?.icon ?? StickyNote
  const hintFor = (title: string) => { const preset = PRESETS.find((p) => p.title === title); return preset ? t[preset.hintKey] : t.hintFreeModule }

  return (
    <div className="central-scroll">
      <div style={{ maxWidth: 1080, margin: "0 auto", padding: "20px var(--gutter) 36px" }}>
        <div className="toolbar" style={{ marginBottom: 6 }}>
          <button className="btn btn-ghost btn-sm" onClick={() => setView({ kind: "board" })}>
            <ArrowLeft size={14} /> {t.campaigns}
          </button>
        </div>
        <h1 style={{ fontSize: 24, fontWeight: 600, letterSpacing: "-0.02em", margin: "2px 0 4px" }}>{t.newCampaignTitle}</h1>
        <p className="muted" style={{ marginTop: 0, maxWidth: 640 }}>
          {t.newCampaignSubtitle}
        </p>

        <section className="card" style={{ padding: 14, marginTop: 16 }}>
          <label className="field-label" htmlFor="prompt">{t.promptLabel}</label>
          <textarea
            id="prompt"
            className="textarea"
            rows={3}
            style={{ fontSize: 16, border: 0, boxShadow: "none", padding: 2 }}
            placeholder={t.promptPlaceholder}
            value={prompt}
            onChange={(e) => { setPrompt(e.target.value); if (error === t.promptEmptyError) setError(null) }}
          />
          <div className="toolbar" style={{ marginTop: 4 }}>
            <button
              className={`btn btn-sm${listening ? " mic-on" : ""}`}
              onClick={() => void toggleMic()}
              disabled={!micEnabled || transcribing}
              title={!captureSupported ? t.sttNotAvailableHere : sttCheckFailed || (sttStatus && !sttStatus.available) ? t.sttUnavailable : listening ? t.dictationStopTitle : t.dictationStartTitle}
              aria-pressed={listening}
            >
              {transcribing ? <Loader2 size={14} className="spin" /> : listening ? <MicOff size={14} /> : <Mic size={14} />}
              {transcribing ? t.micTranscribing : listening ? t.micListening : micEnabled ? t.micDictate : t.micNoVoice}
            </button>
            <span className="spacer" />
          </div>
          {micError && <div style={{ marginTop: 8 }}><Banner tone="err">{micError}</Banner></div>}
          <p className="muted" style={{ margin: "10px 0 0", fontSize: 13, lineHeight: 1.5 }}>{t.afterSubmitHint}</p>
        </section>

        <section className="card" style={{ padding: 14, marginTop: 16 }} aria-label={t.targetKindTitle}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
            <div>
              <label className="field-label" htmlFor="target-kind">{t.targetKindTitle}</label>
              <select
                id="target-kind"
                className="select"
                style={{ width: "100%" }}
                value={categorySel}
                onChange={(e) => { setCategorySel(e.target.value as PromotionCategory | ""); newCampaignLog.info(`persona eligió qué es: ${e.target.value || "auto"}`) }}
              >
                {categoryOptions.map((option) => (
                  <option key={option.value || "auto"} value={option.value}>{option.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label" htmlFor="target-goal">{t.goalTitle}</label>
              <select
                id="target-goal"
                className="select"
                style={{ width: "100%" }}
                value={goalSel}
                onChange={(e) => { setGoalSel(e.target.value as PromotionGoal | ""); newCampaignLog.info(`persona eligió objetivo: ${e.target.value || "auto"}`) }}
              >
                {goalOptions.map((option) => (
                  <option key={option.value || "auto"} value={option.value}>{option.label}</option>
                ))}
              </select>
            </div>
          </div>
        </section>

        <section className="card" style={{ padding: 14, marginTop: 16 }} aria-label={t.websiteTitle}>
          <span className="field-label">{t.websiteTitle}</span>
          <div className="segmented" role="radiogroup" aria-label={t.websiteTitle}>
            {websiteOptions.map((option) => (
              <button
                key={option.mode}
                type="button"
                role="radio"
                aria-checked={effectiveWebsiteMode === option.mode}
                className={`segmented-option${effectiveWebsiteMode === option.mode ? " is-selected" : ""}`}
                onClick={() => { setWebsiteTouched(true); setWebsiteMode(option.mode); newCampaignLog.info(`persona eligió página web: ${option.mode}`) }}
              >
                <strong>{option.label}</strong>
                <span>{option.desc}</span>
              </button>
            ))}
          </div>
          {!websiteTouched && effectiveWebsiteMode === "existing" && <p className="muted" style={{ margin: "8px 0 0", fontSize: 12.5 }}>{t.websiteAutoExistingHint}</p>}
        </section>

        <div className="toolbar" style={{ marginTop: 22, marginBottom: 10 }}>
          <span className="section-title">{t.resourcesTitle}</span>
          <span className="spacer" />
          {PRESETS.map((p) => (
            <button key={p.title} className="btn btn-sm" onClick={() => addModule(p.title)} disabled={modules.some((m) => m.title === p.title)} title={modules.some((m) => m.title === p.title) ? t.presetAlreadyAdded : undefined}>
              <Plus size={13} /> {t[p.labelKey]}
            </button>
          ))}
          <button className="btn btn-sm" onClick={() => addModule(`Módulo ${modules.length + 1}`)}>
            <Plus size={13} /> {t.freeModule}
          </button>
        </div>

        <div className="modules-grid">
          {modules.map((mod) => {
            const Icon = mod.files.some((f) => f.isVideo) ? Video : mod.files.some((f) => f.isImage) ? ImageIcon : iconFor(mod.title)
            return (
              <article key={mod.id} className="card module-card">
                <header className="module-head">
                  <Icon size={15} style={{ color: "var(--accent)", flexShrink: 0 }} />
                  <input
                    className="module-title"
                    value={mod.title}
                    onChange={(e) => updateModule(mod.id, { title: e.target.value })}
                    aria-label={t.moduleTitleAria}
                  />
                  {modules.length > 1 && (
                    <button className="btn btn-ghost btn-sm btn-icon" onClick={() => removeModule(mod.id)} title={t.removeModule} aria-label={`${t.removeModule} ${mod.title}`}>
                      <X size={14} />
                    </button>
                  )}
                </header>
                <div className="module-body">
                  <textarea
                    className="textarea"
                    rows={4}
                    placeholder={hintFor(mod.title)}
                    aria-label={`${t.moduleContentAria} ${mod.title}`}
                    value={mod.text}
                    onChange={(e) => { updateModule(mod.id, { text: e.target.value }); if (error === t.promptEmptyError) setError(null) }}
                  />
                  {mod.files.length > 0 && (
                    <div className="toolbar" style={{ gap: 8 }}>
                      {mod.files.map((f, i) => (
                        <span key={`${f.name}-${i}`} className="attach-chip">
                          {f.isVideo && f.previewUrl
                            ? <video src={f.previewUrl} muted preload="metadata" style={{ width: 40, height: 26, objectFit: "cover", borderRadius: 5 }} />
                            : f.previewUrl
                              ? <img src={f.previewUrl} alt="" style={{ width: 26, height: 26, objectFit: "cover", borderRadius: 5 }} />
                              : <FileText size={13} style={{ color: "var(--text-2)" }} />}
                          <span style={{ maxWidth: 150, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</span>
                          <button onClick={() => updateModule(mod.id, { files: mod.files.filter((_, j) => j !== i) })} title={t.removeFile} aria-label={`${t.removeFile} ${f.name}`}>
                            <X size={12} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <div>
                    <label className="btn btn-sm" style={{ cursor: "pointer" }}>
                      <Plus size={13} /> {t.attachFiles}
                      <input type="file" multiple hidden accept={mod.title === "Fotos y material" ? "image/*,video/*" : undefined} onChange={(e) => { void onAttach(mod.id, e.target.files); e.target.value = "" }} />
                    </label>
                  </div>
                </div>
              </article>
            )
          })}
        </div>

        {error && (
          <div style={{ marginTop: 16 }}>
            <Banner tone="err">{error}</Banner>
          </div>
        )}

        <div className="toolbar" style={{ marginTop: 22 }}>
          <button className="btn" onClick={() => setView({ kind: "board" })}>{t.cancel}</button>
          <span className="spacer" />
          <button className="btn btn-primary" style={{ height: 38, padding: "0 18px" }} onClick={() => void create()} disabled={creating}>
            {creating ? <Loader2 size={16} className="spin" /> : <Rocket size={16} />}
            {creating ? t.creatingCampaign : t.createCampaignAction}
          </button>
        </div>
      </div>
    </div>
  )
}
