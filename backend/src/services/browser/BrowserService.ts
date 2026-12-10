import { execFile } from "node:child_process"
import { promisify } from "node:util"

const exec = promisify(execFile)

export class BrowserService {
  async check(): Promise<{ playwrightMcp: boolean; detail: string }> {
    try {
      const { stdout } = await exec(process.platform === "win32" ? "where" : "which", ["npx"], { timeout: 5_000 })
      return { playwrightMcp: true, detail: `npx disponible: ${stdout.trim().split("\n")[0]}` }
    } catch {
      return { playwrightMcp: false, detail: "npx no encontrado en PATH (instala Node.js>=20 para @playwright/mcp)" }
    }
  }
}
