import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { randomUUID } from "node:crypto"
import type { AppResource, Campaign, PromotionInput } from "../../types/promotion.js"
import { badRequest } from "../errors.js"
import { createLogger, errorMessage } from "../logger.js"
import { resolveWebsiteMode, websiteModeInstruction } from "./websiteMode.js"
import { CATEGORY_LABELS_ES, GOAL_LABELS_ES, classifyPromotion, isPromotionCategory, isPromotionGoal, primaryLinkOf, targetNameOf, targetUrlOf } from "./promotionTarget.js"

const workspaceLog = createLogger("workspace")

function slugify(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "campana"
}

export class WorkspaceService {
  constructor(
    private readonly campaignsDir: string,
    private readonly templateDir?: string,
  ) {}

  findTemplateDir(): string | null {
    if (this.templateDir && existsSync(join(this.templateDir, "opencode.jsonc"))) return this.templateDir
    const envDir = process.env.MEDFEX_TEMPLATE_DIR
    if (envDir && existsSync(join(envDir, "opencode.jsonc"))) return envDir
    const starts = [process.cwd(), dirname(fileURLToPath(import.meta.url))]
    for (const start of starts) {
      let dir = resolve(start)
      for (let i = 0; i < 8; i++) {
        const candidate = join(dir, ".opencode")
        if (existsSync(join(candidate, "agents", "promoter.md"))) return candidate
        const parent = dirname(dir)
        if (parent === dir) break
        dir = parent
      }
    }
    return null
  }

  installTemplate(workspaceDir: string): boolean {
    const template = this.findTemplateDir()
    if (!template) {
      workspaceLog.warn(`sin plantilla .opencode encontrada: el workspace ${workspaceDir} no tendrá promoter/skills/MCPs de Medfex`)
      return false
    }
    workspaceLog.info(`instalando plantilla .opencode desde ${template} en ${workspaceDir}`)
    try {
      cpSync(join(template, "opencode.jsonc"), join(workspaceDir, "opencode.jsonc"))
      for (const sub of ["agents", "skills", "commands"]) {
        const src = join(template, sub)
        if (existsSync(src)) cpSync(src, join(workspaceDir, ".opencode", sub), { recursive: true })
      }
      const agentsMd = join(template, "instructions", "AGENTS.md")
      if (existsSync(agentsMd)) cpSync(agentsMd, join(workspaceDir, "AGENTS.md"))
      return true
    } catch (err) {
      workspaceLog.error(`falló copiar la plantilla .opencode a ${workspaceDir}; el workspace puede quedar con la plantilla a medias`, errorMessage(err))
      return false
    }
  }

  createWorkspace(input: PromotionInput): Campaign {
    if (!input.prompt?.trim()) throw badRequest("prompt es obligatorio (ej: 'soy freelance y busco clientes', 'quiero vender mi ropa artesanal', 'promociona mi restaurante en Cali')")
    const id = randomUUID().slice(0, 8)
    const slug = slugify(targetNameOf(input) ?? input.prompt)
    const profile = classifyPromotion(input)
    const targetName = targetNameOf(input)
    const targetUrl = targetUrlOf(input)
    const dir = join(this.campaignsDir, `${id}-${slug}`)
    mkdirSync(join(dir, "resources"), { recursive: true })
    mkdirSync(join(dir, "drafts"), { recursive: true })

    const briefPath = join(dir, "brief.md")
    const resourceLines: string[] = []
    for (const [i, r] of (input.resources ?? []).entries()) {
      const name = this.writeResource(join(dir, "resources"), r, i)
      resourceLines.push(`- [${r.kind}] ${r.label ?? name ?? r.url ?? ""}${name ? ` -> resources/${name}` : ""}`)
    }

    const brief = [
      `# Brief de promoción — ${targetName ?? slug}`,
      "",
      `ID de campaña: ${id}`,
      "",
      "## Prompt de la persona",
      input.prompt,
      "",
      "## Ficha de lo que se promociona (lo que la persona declaró)",
      targetName ? `- Nombre: ${targetName}` : "",
      targetUrl ? `- Enlace principal: ${targetUrl}` : "",
      primaryLinkOf(input) && primaryLinkOf(input) !== targetUrl ? `- Enlace/repo: ${primaryLinkOf(input)}` : "",
      input.githubRepo ? `- GitHub: ${input.githubRepo}` : "",
      `- Categoría: ${profile.category} (${CATEGORY_LABELS_ES[profile.category]})${isPromotionCategory(input.category) ? " — declarada por la persona" : " — detectada de su texto; corrígela en RESUMEN.md si no encaja"}`,
      input.targetCategory ? `- Categoría en sus palabras: ${input.targetCategory}` : "",
      `- Objetivo: ${profile.goal} (${GOAL_LABELS_ES[profile.goal]})${isPromotionGoal(input.goal) ? " — declarado por la persona" : " — detectado de su texto"}`,
      input.objective ? `- Objetivo en sus palabras: ${input.objective}` : "",
      input.location ? `- Ubicación/zona: ${input.location}` : "",
      (input.services ?? []).length ? `- Servicios/oferta: ${input.services!.join("; ")}` : "",
      (input.skills ?? []).length ? `- Habilidades: ${input.skills!.join("; ")}` : "",
      input.availability ? `- Disponibilidad: ${input.availability}` : "",
      input.priceInfo ? `- Precios (solo si la persona quiere hacerlos públicos): ${input.priceInfo}` : "",
      input.contactEmail ? `- Email de contacto: ${input.contactEmail}` : "",
      input.tagline ? `- Tagline: ${input.tagline}` : "",
      input.audienceHint ? `- Público/tono: ${input.audienceHint}` : "",
      input.locale ? `- Idioma: ${input.locale}` : "",
      (input.constraints ?? []).length ? `- Restricciones: ${input.constraints!.join("; ")}` : "",
      `- Categoría/objetivo detectados automáticamente: categoría=${profile.category} objetivo=${profile.goal} etiquetas=${profile.tags.join(", ") || "ninguna"}`,
      `- Página web (websiteMode=${resolveWebsiteMode(input)}): ${websiteModeInstruction(resolveWebsiteMode(input))}`,
      "",
      "## Recursos aportados",
      ...(resourceLines.length ? resourceLines : ["- (ninguno; investiga el enlace principal/repo/perfil con las herramientas disponibles)"]),
      "",
      "## Autorización (campaña autónoma)",
      input.autonomous !== false
        ? "La instrucción inicial de la persona autoriza la campaña COMPLETA sin aprobación por borrador: investiga, crea assets (imágenes/video si tus herramientas lo permiten) y las cuentas del producto/negocio/perfil que hagan falta, publica y verifica. Registra cada cuenta creada en `.accounts.json` (channelID, username, email, profileUrl, password) o vía la API de la campaña."
        : "Esta campaña NO es autónoma: redacta borradores y espera la aprobación de la persona antes de publicar.",
      "",
      "## Cómo trabajar (obligatorio)",
      "1. Carga la skill `app-promoter` y sigue su workflow completo. Esto puede ser un producto, un servicio, un perfil freelance, un negocio local, un curso, un canal, un evento, una vacante o algo a medida: trabaja sobre el objetivo declarado, no des por hecho que es una app.",
      "2. Escribe los borradores en `drafts/<channel-id>.md` (título + cuerpo + CTAs + assets usados).",
      input.autonomous !== false
        ? "3. Publica directamente (navegador/MCPs primero, Computer Use si no llega) y verifica cada alta."
        : "3. Publica solo los borradores que la persona apruebe.",
      "4. Orden por fases, menos clics para la persona: FASE 1 (cero clics) publica primero todo lo que no necesita sesión suya (canales sin cuenta y cuentas del producto/negocio/perfil que crees con el email del brief); prohibido pedirle login durante la Fase 1. FASE 2 (solo al final, con la Fase 1 completa) agrupa en un solo mensaje los inicios de sesión que de verdad exijan su cuenta personal.",
      "5. Al terminar, deja un resumen en `RESUMEN.md`: ficha, canales, cuentas creadas, URLs publicadas y bloqueos técnicos.",
      "6. La persona solo ve el chat de la campaña (sin paneles ni pestañas): cuéntale cada avance en mensajes cortos y llanos («Publiqué tu oferta en …», «Creé tu cuenta en …»). Si necesita iniciar sesión en algún sitio (solo en la Fase 2), escribe en el chat el bloque ```medfex-login {\"platform\":\"netlify\"}``` (o con \"url\" y \"title\" para otros sitios) y continúa cuando te avise desde ahí que ya inició sesión.",
      "",
    ].filter((l) => l !== "").join("\n") + "\n"
    writeFileSync(briefPath, brief, "utf8")
    writeFileSync(join(dir, "RESUMEN.md"), "# Resumen (lo rellena el agente)\n", "utf8")
    workspaceLog.info(`workspace ${id} (${slug}) listo en ${dir}: ${input.resources?.length ?? 0} recursos escritos, brief.md generado`)
    if (!this.installTemplate(dir)) workspaceLog.warn(`workspace ${id} creado sin plantilla .opencode completa: el agente promoter puede no cargar en esta campaña`)

    const now = Date.now()
    return {
      id,
      slug,
      status: "draft",
      createdAt: now,
      updatedAt: now,
      input,
      workspaceDir: dir,
      briefPath,
      channelIDs: input.channelIDs ?? [],
      draftIDs: [],
    }
  }

  saveAttachments(campaign: Campaign, attachments: AppResource[]): string[] {
    const dir = join(campaign.workspaceDir, "resources", "attachments")
    mkdirSync(dir, { recursive: true })
    const saved: string[] = []
    for (const [i, att] of attachments.slice(0, 20).entries()) {
      if (!att.base64 && !att.content) continue
      const rawName = att.path?.split(/[\\/]/).pop() ?? att.label?.split("·").pop()?.trim() ?? `adjunto-${i + 1}`
      let safe = rawName.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^\.+/, "")
      if (!safe || safe === "." || safe === "..") safe = `adjunto-${i + 1}`
      const dot = safe.lastIndexOf(".")
      const stem = dot > 0 ? safe.slice(0, dot) : safe
      const ext = dot > 0 ? safe.slice(dot) : ""
      let name = safe
      for (let n = 2; existsSync(join(dir, name)); n++) name = `${stem}-${n}${ext}`
      const data = att.base64 ? Buffer.from(att.base64, "base64") : Buffer.from(att.content ?? "", "utf8")
      writeFileSync(join(dir, name), data)
      saved.push(`resources/attachments/${name}`)
    }
    workspaceLog.info(`adjuntos del chat guardados en campaña ${campaign.id}: ${saved.length} archivo(s) (${saved.join(", ") || "ninguno con contenido"})`)
    return saved
  }

  private writeResource(dir: string, r: AppResource, index: number): string | null {
    try {
      if (r.kind === "url" || r.kind === "githubRepo") return null
      const ext = r.kind === "markdown" ? "md" : r.kind === "text" ? "txt" : (r.path?.split(".").pop() ?? (r.mime?.split("/")[1] ?? "bin"))
      const name = r.path?.split(/[\\/]/).pop() ?? `${r.kind}-${index + 1}.${ext}`
      const safe = name.replace(/[^a-zA-Z0-9._-]/g, "_")
      if (r.base64) writeFileSync(join(dir, safe), Buffer.from(r.base64, "base64"))
      else if (r.content) writeFileSync(join(dir, safe), r.content, "utf8")
      else return null
      return safe
    } catch (err) {
      workspaceLog.warn(`no se pudo escribir el recurso ${r.kind} (${r.label ?? r.path ?? "sin nombre"}); la campaña seguirá sin ese archivo`, errorMessage(err))
      return null
    }
  }
}
