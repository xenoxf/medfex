import type { AccessPathType, ConnectIntent, ConnectorPlatform, HostingPlatformId } from "../../types/promotion.js"
import { badRequest } from "../errors.js"
import { createLogger } from "../logger.js"

const connectorLog = createLogger("connectors")

/**
 * Plataformas completas con MCP oficial y login OAuth tipo ChatGPT:
 * el botón "Conectar" de la app abre la autorización del usuario (OpenCode hace
 * el flujo OAuth/PKCE del MCP al conectarse) y desde ahí el agente ya opera
 * esa cuenta. Solo plataformas CON MCP (nada de formularios dashboard a ciegas
 * cuando existe una vía estructurada).
 */
const PLATFORMS: ConnectorPlatform[] = [
  {
    id: "netlify",
    name: "Netlify",
    mcpUrl: "https://mcp.netlify.com/mcp",
    mcpServerName: "netlify",
    loginUrl: "https://app.netlify.com/",
    docsUrl: "https://docs.netlify.com/build/build-with-ai/agent-setup-guides/set-up-claude-code-for-netlify/",
    authType: "oauth",
    notes: "MCP oficial remoto (OAuth 2.1). Alternativas: token personal (NETLIFY_AUTH_TOKEN) o deploy anónimo temporal con la CLI.",
  },
  {
    id: "vercel",
    name: "Vercel",
    mcpUrl: "https://mcp.vercel.com",
    mcpServerName: "vercel",
    loginUrl: "https://vercel.com/login",
    docsUrl: "https://vercel.com/docs/agent-resources/vercel-mcp",
    authType: "oauth",
    notes: "MCP oficial remoto con OAuth; OpenCode es cliente soportado. Requiere autorizar también el equipo (team) dueño del proyecto.",
  },
  {
    id: "wix",
    name: "Wix",
    mcpUrl: "https://mcp.wix.com/mcp",
    mcpServerName: "wix",
    loginUrl: "https://www.wix.com/login",
    docsUrl: "https://dev.wix.com/docs/api-reference/articles/ai-tools/about-the-wix-mcp",
    authType: "oauth",
    notes: "MCP oficial (sign-in al conectar o API key + wix-account-id). StartDeployWebsite permite publicar HTML estático sin login previo.",
  },
]

export interface AccessPathOptions {
  /** ¿El modelo actual resiste bien Computer Use en esta tarea? (default true) */
  computerUseReliable?: boolean
  /** ¿El MCP de la plataforma está conectado en el Location? */
  mcpConnected?: boolean
}

export class ConnectorService {
  list(): ConnectorPlatform[] {
    return [...PLATFORMS]
  }

  get(id: string): ConnectorPlatform | undefined {
    return PLATFORMS.find((p) => p.id === id)
  }

  private require(id: string): ConnectorPlatform {
    const platform = this.get(id)
    if (!platform) throw badRequest(`Plataforma desconocida: ${id}. Disponibles: ${PLATFORMS.map((p) => p.id).join(", ")}`)
    return platform
  }

  /**
   * Orden de rutas según la política del producto:
   * - Si Computer Use es fiable para el modelo: computer_use primero, luego mcp, luego sesión de usuario.
   * - Si no lo es (seguridad extra del sitio, modelo débil en escritorio): mcp conectado primero,
   *   después computer_use, y la sesión iniciada por el botón como último recurso.
   */
  accessPaths(id: HostingPlatformId | string, options: AccessPathOptions = {}): AccessPathType[] {
    this.require(id)
    const reliable = options.computerUseReliable !== false
    connectorLog.debug(`vías para ${id}: computerUseReliable=${reliable} mcpConnected=${options.mcpConnected === true}`)
    const ordered = reliable
      ? (["computer_use", "mcp", "user_session"] as AccessPathType[])
      : options.mcpConnected
        ? (["mcp", "user_session", "computer_use"] as AccessPathType[])
        : (["user_session", "mcp", "computer_use"] as AccessPathType[])
    return ordered
  }

  /**
   * Intent de conexión para el botón de la app ("Conectar Netlify", estilo ChatGPT):
   * la UI abre authUrl en el navegador del usuario; OpenCode completa el OAuth del MCP
   * al conectar el servidor en el Location de la campaña.
   */
  connectIntent(id: HostingPlatformId | string): ConnectIntent {
    const platform = this.require(id)
    connectorLog.info(`intent de conexión creado para ${platform.id}: ${platform.loginUrl}`)
    return {
      platform: platform.id,
      buttonLabel: `Conectar con ${platform.name}`,
      authUrl: platform.loginUrl,
      mcpUrl: platform.mcpUrl,
      status: "awaiting_user_signin",
      instructions: `1) La persona inicia sesión/aprueba en ${platform.name} (se abre authUrl). 2) El backend conecta el MCP "${platform.mcpServerName}" (${platform.mcpUrl}) en el workspace de la campaña. 3) Desde ahí el agente despliega sin tocar el dashboard. Mientras tanto, la vía computer_use puede intentarse primero si el modelo la soporta.`,
    }
  }
}
