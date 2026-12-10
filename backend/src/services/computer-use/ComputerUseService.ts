import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { homedir, tmpdir } from "node:os"
import { promisify } from "node:util"

const exec = promisify(execFile)

/**
 * Computer Use de escritorio vía MCP `open-computer-use` (npm:
 * @opensymph/open-computer-use; binarios `open-computer-use` / `ocu`).
 *
 * Este servicio NO controla el PC: comprueba instalación y permisos
 * (`ocu doctor`) para que la UI pueda decir "esto funciona / falta X"
 * antes de que el agente lo intente. El control real ocurre dentro de
 * OpenCode con las tools del MCP (con permiso "ask" por acción).
 *
 * Kill-switch: si existe <tmp>/medfex-computer-use-stop, el agente debe
 * parar (la skill `computer-use-playbook` lo exige; aquí lo exponemos).
 */
export const COMPUTER_USE_STOP_FILE = join(tmpdir(), "medfex-computer-use-stop")

export class ComputerUseService {
  stopRequested(): boolean {
    return existsSync(COMPUTER_USE_STOP_FILE)
  }

  async check(): Promise<{ installed: boolean; doctorOk: boolean; detail: string }> {
    const bin = await this.findBinary()
    if (!bin) {
      return {
        installed: false,
        doctorOk: false,
        detail: "open-computer-use no está instalado. Instala con: npm i -g @opensymph/open-computer-use && ocu doctor",
      }
    }
    try {
      const { stdout, stderr } = await exec(bin, ["doctor"], { timeout: 20_000 })
      const out = `${stdout} ${stderr}`.trim()
      const ok = /ok|ready|granted|accessibility.*(ok|granted)|screen recording.*(ok|granted)/i.test(out)
      return { installed: true, doctorOk: ok, detail: out.slice(0, 500) || "doctor ejecutado sin salida" }
    } catch (err) {
      const e = err as { stdout?: string; stderr?: string; message?: string }
      return { installed: true, doctorOk: false, detail: (`${e.stdout ?? ""} ${e.stderr ?? ""}`.trim() || e.message || "doctor falló").slice(0, 500) }
    }
  }

  private async findBinary(): Promise<string | null> {
    for (const name of ["open-computer-use", "ocu"]) {
      try {
        const { stdout } = await exec(process.platform === "win32" ? "where" : "which", [name], { timeout: 5_000 })
        const first = stdout.trim().split("\n")[0]
        if (first) return first
      } catch { /* siguiente candidato */ }
    }
    const npmGlobal = join(homedir(), ".npm-global", "bin")
    for (const name of ["open-computer-use", "ocu"]) {
      const candidate = join(npmGlobal, name)
      if (existsSync(candidate)) return candidate
    }
    return null
  }
}
