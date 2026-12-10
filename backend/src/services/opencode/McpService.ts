import type { OpenCodeHostService } from "./OpenCodeHostService.js"
import { badRequest } from "../errors.js"
import { createLogger } from "../logger.js"

const mcpLog = createLogger("mcp")

export interface McpLocalInput {
  command: string[]
  cwd?: string
  environment?: Record<string, string>
  disabled?: boolean
  codemode?: boolean
  timeout?: number
}

export interface McpRemoteInput {
  url: string
  headers?: Record<string, string>
  oauth?: false | Record<string, unknown>
  disabled?: boolean
  codemode?: boolean
  timeout?: number
}

/**
 * MCPs del agente: estado, catálogo de recursos y alta/baja/conexión en runtime.
 * La configuración declarativa vive en opencode.jsonc (mcp.servers); esto es el
 * panel de control para la UI ("qué MCPs están conectados y cuáles necesitan auth").
 */
export class McpService {
  constructor(private readonly hosts: OpenCodeHostService) {}

  private loc(directory?: string) {
    return directory ? { location: { directory } } : {}
  }

  async list(directory?: string) {
    const out = await (await this.hosts.ensure()).mcp.list(this.loc(directory))
    return out // { location, data: McpServer[] } con status: connected|pending|disabled|failed|needs_auth
  }

  async resourceCatalog(directory?: string) {
    return (await this.hosts.ensure()).mcp.resource.catalog(this.loc(directory))
  }

  async add(server: string, config: McpLocalInput | McpRemoteInput, directory?: string) {
    mcpLog.info(`añadiendo servidor MCP ${server} en ${directory ?? "Location por defecto"} (${"command" in config ? "local" : "remoto"})`)
    if (!server.trim()) throw badRequest("server es obligatorio")
    if (!("command" in config) && !("url" in config)) throw badRequest("config necesita command (local) o url (remote)")
    const typed = "command" in config ? { type: "local" as const, ...config } : { type: "remote" as const, ...config }
    await (await this.hosts.ensure()).experimental.mcp.add({ server, ...this.loc(directory), config: typed as never })
  }

  async remove(server: string, directory?: string) {
    mcpLog.info(`eliminando servidor MCP ${server} en ${directory ?? "Location por defecto"}`)
    await (await this.hosts.ensure()).experimental.mcp.remove({ server, ...this.loc(directory) })
  }

  async connect(server: string, directory?: string) {
    mcpLog.info(`conectando servidor MCP ${server} en ${directory ?? "Location por defecto"}`)
    await (await this.hosts.ensure()).experimental.mcp.connect({ server, ...this.loc(directory) })
    mcpLog.info(`servidor MCP ${server} conectado`)
  }

  async disconnect(server: string, directory?: string) {
    mcpLog.info(`desconectando servidor MCP ${server} en ${directory ?? "Location por defecto"}`)
    await (await this.hosts.ensure()).experimental.mcp.disconnect({ server, ...this.loc(directory) })
  }

  /** Token OAuth de cliente MCP (para apps MCP embebidas); normalmente no se usa desde la UI. */
  async clientToken(server: string, directory?: string) {
    return (await this.hosts.ensure()).experimental.mcp.client.token({ server, ...this.loc(directory) } as never)
  }
}
