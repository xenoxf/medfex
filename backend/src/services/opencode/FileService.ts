import type { OpenCodeHostService } from "./OpenCodeHostService.js"
import { badRequest, requiredString } from "../errors.js"

export class FileService {
  constructor(private readonly hosts: OpenCodeHostService) {}

  private loc(directory?: string) {
    return directory ? { location: { directory } } : {}
  }

  async read(path: string, directory?: string) {
    requiredString(path, "path")
    const bytes = await (await this.hosts.ensure()).file.read({ path, ...this.loc(directory) })
    return { path, base64: Buffer.from(bytes).toString("base64"), byteLength: bytes.byteLength }
  }

  async list(path?: string, directory?: string) {
    return (await this.hosts.ensure()).file.list({ path, ...this.loc(directory) })
  }

  async find(query: string, directory?: string, limit?: number) {
    requiredString(query, "query")
    return (await this.hosts.ensure()).file.find({ query, limit, ...this.loc(directory) })
  }

  async write(path: string, base64: string, directory?: string) {
    requiredString(path, "path")
    if (typeof base64 !== "string") throw badRequest("base64 es obligatorio")
    const payload = new Uint8Array(Buffer.from(base64, "base64"))
    return (await this.hosts.ensure()).experimental.file.write({ path, payload, ...this.loc(directory) })
  }

  async watch(path: string, directory?: string) {
    requiredString(path, "path")
    await (await this.hosts.ensure()).experimental.file.watch({ path, ...this.loc(directory) })
  }

  async unwatch(path: string, directory?: string) {
    requiredString(path, "path")
    await (await this.hosts.ensure()).experimental.file.unwatch({ path, ...this.loc(directory) })
  }
}
