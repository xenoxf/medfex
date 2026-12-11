import type { OpenCodeHostService } from "./OpenCodeHostService.js"
import { badRequest, requiredString } from "../errors.js"
import { createLogger } from "../logger.js"

const mcpLog = createLogger("mcp")

export interface McpTimeoutInput {
  startup?: number
  catalog?: number
  execution?: number
}

export interface McpLocalInput {
  command: string[]
  cwd?: string
  environment?: Record<string, string>
  disabled?: boolean
  codemode?: boolean
  timeout?: McpTimeoutInput
}

export interface McpOAuthInput {
  client_id?: string
  client_secret?: string
  scope?: string
  callback_port?: number
  redirect_uri?: string
  auth_server_metadata_url?: string
}

export interface McpRemoteInput {
  url: string
  headers?: Record<string, string>
  oauth?: false | McpOAuthInput
  disabled?: boolean
  codemode?: boolean
  timeout?: McpTimeoutInput
}

export class McpService {
  constructor(private readonly hosts: OpenCodeHostService) {}

  private loc(directory?: string) {
    return directory ? { location: { directory } } : {}
  }

  async list(directory?: string) {
    return (await this.hosts.ensure()).mcp.list(this.loc(directory))
  }

  async resourceCatalog(directory?: string) {
    return (await this.hosts.ensure()).mcp.resource.catalog(this.loc(directory))
  }

  async add(server: string, config: McpLocalInput | McpRemoteInput, directory?: string) {
    requiredString(server, "server")
    if (!config || typeof config !== "object") throw badRequest("config necesita command (local) o url (remote)")
    mcpLog.info(`añadiendo servidor MCP ${server} en ${directory ?? "Location por defecto"} (${"command" in config ? "local" : "remoto"})`)
    if (!("command" in config) && !("url" in config)) throw badRequest("config necesita command (local) o url (remote)")
    const typed = "command" in config ? { type: "local" as const, ...config } : { type: "remote" as const, ...config }
    await (await this.hosts.ensure()).experimental.mcp.add({ server, ...this.loc(directory), config: typed })
  }

  async remove(server: string, directory?: string) {
    await (await this.hosts.ensure()).experimental.mcp.remove({ server, ...this.loc(directory) })
  }

  async connect(server: string, directory?: string) {
    mcpLog.info(`conectando servidor MCP ${server} en ${directory ?? "Location por defecto"}`)
    await (await this.hosts.ensure()).experimental.mcp.connect({ server, ...this.loc(directory) })
  }

  async disconnect(server: string, directory?: string) {
    mcpLog.info(`desconectando servidor MCP ${server} en ${directory ?? "Location por defecto"}`)
    await (await this.hosts.ensure()).experimental.mcp.disconnect({ server, ...this.loc(directory) })
  }

  async clientToken(server: string, directory?: string, ticket?: string) {
    return (await this.hosts.ensure()).experimental.mcp.client.token({ name: server, ...this.loc(directory), ...(ticket ? { "x-opencode-ticket": ticket } : {}) })
  }
}
