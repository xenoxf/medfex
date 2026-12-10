import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { homedir, tmpdir } from "node:os"
import { promisify } from "node:util"

const exec = promisify(execFile)

export const COMPUTER_USE_STOP_FILE = join(tmpdir(), "medfex-computer-use-stop")

export function isDoctorOk(output: string): boolean {
  const out = output.toLowerCase()
  if (!out.trim()) return false
  if (/\b(not|never|no)\s+(ok|ready|granted)\b/.test(out)) return false
  if (/\b(broken|denied|missing|failed|failure|error|without)\b/.test(out)) return false
  return /(^|[\s:\-])ok\b|\bready\b|\bgranted\b/.test(out)
}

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
      const ok = isDoctorOk(out)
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
      } catch { }
    }
    const npmGlobal = join(homedir(), ".npm-global", "bin")
    for (const name of ["open-computer-use", "ocu"]) {
      const candidate = join(npmGlobal, name)
      if (existsSync(candidate)) return candidate
    }
    return null
  }
}
