import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { randomUUID } from "node:crypto"
import type { AppResource, Campaign, PromotionInput } from "../../types/promotion.js"
import { badRequest } from "../errors.js"
import { createLogger } from "../logger.js"

const workspaceLog = createLogger("workspace")

function slugify(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "campana"
}

/**
 * Prepara el workspace (Location de OpenCode) de cada campaña:
 *   <campaignsDir>/<id>-<slug>/
 *     brief.md          <- prompt humano + ficha de la app + recursos enlazados
 *     resources/        <- archivos/imágenes/markdowns que aportó el usuario
 *     drafts/           <- el agente escribe aquí los borradores por canal para revisión
 *     manifest.json     <- Campaign serializada (la lee CampaignStore)
 */
export class WorkspaceService {
  constructor(
    private readonly campaignsDir: string,
    private readonly templateDir?: string,
  ) {}

  /**
   * Localiza la plantilla .opencode del proyecto (config + agentes + skills).
   * OpenCode descubre la config desde el Location de la sesión, y las campañas
   * viven fuera del repo: sin copiar la plantilla, el agente promoter no
   * existiría en esas sesiones. Busca en: env, ancestros del cwd y del módulo.
   */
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

  /** Copia la plantilla OpenCode (opencode.jsonc en raíz + .opencode/{agents,skills,commands} + AGENTS.md) al workspace. */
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
    } catch {
      return false
    }
  }

  createWorkspace(input: PromotionInput): Campaign {
    if (!input.prompt?.trim()) throw badRequest("prompt es obligatorio (ej: 'quiero que promociones mi app')")
    const id = randomUUID().slice(0, 8)
    const slug = slugify(input.appName ?? input.prompt)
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
      `# Brief de promoción — ${input.appName ?? slug}`,
      "",
      `ID de campaña: ${id}`,
      "",
      "## Prompt de la persona",
      input.prompt,
      "",
      "## Ficha de la app (lo que la persona declaró)",
      input.appName ? `- Nombre: ${input.appName}` : "",
      input.appUrl ? `- Web: ${input.appUrl}` : "",
      input.githubRepo ? `- GitHub: ${input.githubRepo}` : "",
      input.contactEmail ? `- Email de contacto del producto: ${input.contactEmail}` : "",
      input.tagline ? `- Tagline: ${input.tagline}` : "",
      input.audienceHint ? `- Público/tono: ${input.audienceHint}` : "",
      input.locale ? `- Idioma: ${input.locale}` : "",
      (input.constraints ?? []).length ? `- Restricciones: ${input.constraints!.join("; ")}` : "",
      "",
      "## Recursos aportados",
      ...(resourceLines.length ? resourceLines : ["- (ninguno; investiga la web/repo con las herramientas disponibles)"]),
      "",
      "## Autorización (campaña autónoma)",
      input.autonomous !== false
        ? "La instrucción inicial de la persona autoriza la campaña COMPLETA sin aprobación por borrador: investiga, crea assets (imágenes/video si tus herramientas lo permiten) y las cuentas del producto que hagan falta, publica y verifica. Registra cada cuenta creada en `.accounts.json` (channelID, username, email, profileUrl, password) o vía la API de la campaña."
        : "Esta campaña NO es autónoma: redacta borradores y espera la aprobación de la persona antes de publicar.",
      "",
      "## Cómo trabajar (obligatorio)",
      "1. Carga la skill `app-promoter` y sigue su workflow completo.",
      "2. Escribe los borradores en `drafts/<channel-id>.md` (título + cuerpo + CTAs + assets usados).",
      input.autonomous !== false
        ? "3. Publica directamente (navegador/MCPs primero, Computer Use si no llega) y verifica cada alta."
        : "3. Publica solo los borradores que la persona apruebe.",
      "4. Al terminar, deja un resumen en `RESUMEN.md`: ficha, canales, cuentas creadas, URLs publicadas y bloqueos técnicos.",
      "",
    ].filter((l) => l !== "").join("\n") + "\n"
    writeFileSync(briefPath, brief, "utf8")
    writeFileSync(join(dir, "RESUMEN.md"), "# Resumen (lo rellena el agente)\n", "utf8")
    workspaceLog.info(`workspace ${id} (${slug}) listo en ${dir}: ${input.resources?.length ?? 0} recursos escritos, brief.md generado`)
    this.installTemplate(dir)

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

  private writeResource(dir: string, r: AppResource, index: number): string | null {
    try {
      if (r.kind === "url" || r.kind === "githubRepo") return null // quedan como enlaces en el brief
      const ext = r.kind === "markdown" ? "md" : r.kind === "text" ? "txt" : (r.path?.split(".").pop() ?? (r.mime?.split("/")[1] ?? "bin"))
      const name = r.path?.split(/[\\/]/).pop() ?? `${r.kind}-${index + 1}.${ext}`
      const safe = name.replace(/[^a-zA-Z0-9._-]/g, "_")
      if (r.base64) writeFileSync(join(dir, safe), Buffer.from(r.base64, "base64"))
      else if (r.content) writeFileSync(join(dir, safe), r.content, "utf8")
      else return null
      return safe
    } catch {
      return null
    }
  }
}
