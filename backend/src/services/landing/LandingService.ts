import { existsSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import { randomUUID } from "node:crypto"
import type { AppResource, Campaign, HostingPlatformId, LandingSite } from "../../types/promotion.js"
import { badRequest } from "../errors.js"
import type { CampaignStore } from "../promotion/CampaignStore.js"
import type { SessionService } from "../opencode/SessionService.js"
import type { McpService } from "../opencode/McpService.js"
import type { ConnectorService } from "./ConnectorService.js"
import { readJsonValue, writeFileAtomicSync } from "../jsonStore.js"
import { createLogger, errorMessage } from "../logger.js"
import { resolveWebsiteMode } from "../promotion/websiteMode.js"
import { primaryLinkOf, targetNameOf } from "../promotion/promotionTarget.js"

const landingLog = createLogger("landing")

function esc(text: string): string {
  return text.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" })[c]!)
}

function safeCtaUrl(value: string | undefined): string | undefined {
  if (!value) return undefined
  const url = value.trim()
  if (/^https?:\/\//i.test(url) || /^mailto:/i.test(url) || url.startsWith("#")) return url
  if (url.startsWith("/") && !url.startsWith("//")) return url
  return undefined
}

export class LandingService {
  constructor(private readonly deps: {
    campaigns: CampaignStore
    sessions: SessionService
    mcp: McpService
    connectors: ConnectorService
  }) {}

  private assertWebsiteOptedIn(campaign: Campaign): void {
    const mode = resolveWebsiteMode(campaign.input)
    if (mode !== "create") {
      landingLog.warn(`landing bloqueada en la campaña ${campaign.id}: websiteMode=${mode} (la persona no pidió crear una web)`)
      throw badRequest(`Esta campaña no tiene activada la creación de página web (websiteMode=${mode}): no se genera ni se despliega ninguna landing. Si la persona la quiere, que lo diga en el chat o elija «Crear una página» al crear la campaña.`)
    }
  }

  generate(campaignID: string): LandingSite {
    const campaign = this.deps.campaigns.get(campaignID)
    this.assertWebsiteOptedIn(campaign)
    const dir = join(campaign.workspaceDir, "landing")
    mkdirSync(dir, { recursive: true })
    if (!existsSync(join(dir, "index.html"))) {
      writeFileAtomicSync(join(dir, "index.html"), this.template(campaign))
    }
    const manifestPath = join(dir, "landing.json")
    const stored = readJsonValue<LandingSite>(manifestPath)
    const site: LandingSite = stored ?? {
      id: randomUUID().slice(0, 8),
      campaignID,
      platform: "netlify",
      status: "generated",
      localDir: dir,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    if (site.status !== "live") site.status = "generated"
    writeFileAtomicSync(manifestPath, JSON.stringify(site, null, 2))
    landingLog.info(`landing generada campaña=${campaignID} carpeta=${dir} estado=${site.status}`)
    return site
  }

  list(campaignID: string): LandingSite[] {
    const campaign = this.deps.campaigns.get(campaignID)
    const manifestPath = join(campaign.workspaceDir, "landing", "landing.json")
    const stored = readJsonValue<LandingSite>(manifestPath)
    return stored ? [stored] : []
  }

  async deploy(campaignID: string, platform: HostingPlatformId, options: { computerUseReliable?: boolean } = {}) {
    const campaign = this.deps.campaigns.get(campaignID)
    const connector = this.deps.connectors.get(platform)
    if (!connector) throw badRequest(`Plataforma no soportada: ${platform}`)
    if (!campaign.sessionID) throw badRequest("La campaña no tiene sesión; créala primero")
    const site = this.generate(campaignID)
    site.platform = platform

    let mcpConnected = false
    try {
      const mcpOut = await this.deps.mcp.list(campaign.workspaceDir)
      mcpConnected = (mcpOut.data ?? []).some((m: { name?: string }) => m.name === connector.mcpServerName)
    } catch (err) {
      landingLog.debug(`no pude listar MCPs para ${platform} (host frío: asumo no conectado)`, errorMessage(err))
    }

    const paths = this.deps.connectors.accessPaths(platform, { computerUseReliable: options.computerUseReliable, mcpConnected })
    const accessPath = paths[0]!
    landingLog.info(`deploy campaña=${campaignID} plataforma=${platform} mcpConectado=${mcpConnected} vía=${accessPath} orden=${paths.join(" > ")}`)
    site.accessPath = accessPath
    site.status = "deploy_requested"
    site.updatedAt = Date.now()
    this.save(site)

    const task = this.deployTask(site, connector.name, accessPath)
    try {
      await this.deps.sessions.prompt(campaign.sessionID, { text: task, metadata: { medfexInternal: true, origin: "medfex-internal" } })
    } catch (err) {
      site.status = "failed"
      site.updatedAt = Date.now()
      this.save(site)
      landingLog.error(`no se pudo enviar el encargo de despliegue a la sesión ${campaign.sessionID}; la landing queda en estado failed`, errorMessage(err))
      throw err
    }
    landingLog.info(`encargo de despliegue enviado a la sesión ${campaign.sessionID} vía ${accessPath} (${task.length} chars)`)
    return { site, accessPath, connectIntent: accessPath === "user_session" ? this.deps.connectors.connectIntent(platform) : undefined }
  }

  private save(site: LandingSite): void {
    writeFileAtomicSync(join(site.localDir, "landing.json"), JSON.stringify({ ...site, updatedAt: Date.now() }, null, 2))
  }

  private deployTask(site: LandingSite, platformName: string, path: string): string {
    const common = [
      `Despliega la landing de la campaña en ${platformName}. La landing ya está generada en landing/index.html (revisa y ajusta el copy con la ficha de brief.md si falta algo; no inventes datos).`,
      path === "computer_use" && "Vía: COMPUTER USE / navegador (Playwright primero; escritorio solo si el navegador no llega). Crea la cuenta del producto si hace falta (identidad del brief) y regístrala. Sigue la skill browser-publishing.",
      path === "mcp" && `Vía: MCP oficial "${site.platform}" ya conectado en este workspace. Usa sus tools para crear el proyecto/sitio y desplegar la carpeta landing/ (Netlify: deploy; Vercel: create_deployment/deploy_to_vercel; Wix: StartDeployWebsite).`,
      path === "user_session" && `Vía: sesión del usuario. La persona solo usa el chat de la campaña: si necesita iniciar sesión, escribe en el chat un mensaje llano explicando para qué y seguido de este bloque exacto (la app lo convierte en un botón; al terminar, la persona pulsa «Ya inicié sesión, continuar» y recibirás un mensaje en esta sesión): \`\`\`medfex-login {"platform":"${site.platform}","reason":"Necesito tu sesión en ${platformName} para publicar tu página"} \`\`\`. Prepara todo antes: deja la carpeta landing/ lista y, si el navegador ya tiene sesión iniciada, despliega tú mismo; si no, detente en el login, regístralo en RESUMEN.md y sigue con el resto de la campaña.`,
      "Al terminar: verifica que la URL pública carga (captura/snapshot), escribe la URL en landing/landing.json (status live) y en RESUMEN.md, y crea/actualiza el borrador del canal landing si aplica.",
    ].filter(Boolean)
    return common.join("\n")
  }

  private template(campaign: Campaign): string {
    const { input } = campaign
    const name = esc(targetNameOf(input) ?? campaign.slug)
    const tagline = esc(input.tagline ?? input.prompt)
    const cta = safeCtaUrl(primaryLinkOf(input)) ?? "#"
    const features = (input.resources ?? [])
      .filter((r: AppResource) => r.label)
      .map((r: AppResource) => `        <li>${esc(r.label!)}</li>`)
      .join("\n")
    return `<!doctype html>
<html lang="${esc(input.locale ?? "es")}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${name}</title>
<meta name="description" content="${tagline}" />
<style>
  body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:0;background:#0b0e14;color:#e6e9ef}
  main{max-width:880px;margin:0 auto;padding:64px 24px;text-align:center}
  h1{font-size:clamp(2rem,6vw,3.4rem);margin:.2em 0}
  p.tagline{font-size:1.25rem;color:#aeb6c6}
  a.cta{display:inline-block;margin-top:28px;padding:14px 28px;border-radius:999px;background:#6366f1;color:#fff;text-decoration:none;font-weight:600}
  ul{list-style:none;padding:0;margin-top:40px;color:#aeb6c6}
  li{margin:8px 0}
  footer{margin-top:64px;font-size:.85rem;color:#6b7385}
</style>
</head>
<body>
<main>
  <h1>${name}</h1>
  <p class="tagline">${tagline}</p>
  <a class="cta" href="${esc(cta)}">Empezar</a>
${features ? `  <ul>\n${features}\n  </ul>` : ""}
  <footer>Generado por Medfex · Campaña ${esc(campaign.id)}</footer>
</main>
</body>
</html>
`
  }
}
