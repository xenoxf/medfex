import { execFile } from "node:child_process"
import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs"
import { join } from "node:path"
import { homedir, tmpdir } from "node:os"
import { promisify } from "node:util"
import { createLogger, errorMessage } from "../logger.js"

const exec = promisify(execFile)
const computerUseLog = createLogger("computer-use")

export const COMPUTER_USE_STOP_FILE = join(tmpdir(), "medfex-computer-use-stop")
export const COMPUTER_USE_BIN_ENV = "MEDFEX_COMPUTER_USE_BIN"
export const COMPUTER_USE_NPX_PACKAGE = "@opensymph/open-computer-use@1"

export type ComputerUseVia = "env" | "path" | "npm-global" | "known-dir" | "npx"

export interface ComputerUseStatus {
  installed: boolean
  doctorOk: boolean
  detail: string
  bin?: string
  command?: string[]
  via?: ComputerUseVia
}

interface Launcher {
  command: string[]
  via: ComputerUseVia
}

export function isDoctorOk(output: string): boolean {
  const out = output.toLowerCase()
  if (!out.trim()) return false
  if (/\b(not|never|no)\s+(ok|ready|granted)\b/.test(out)) return false
  if (/\b(broken|denied|missing|failed|failure|error|without)\b/.test(out)) return false
  return /(^|[\s:\-])ok\b|\bready\b|\bgranted\b/.test(out)
}

export function hasLinuxDesktopSession(env: Record<string, string | undefined>, runUserDirExists: boolean): boolean {
  if (env.DISPLAY?.trim() || env.WAYLAND_DISPLAY?.trim()) return true
  return runUserDirExists
}

export function isLinuxDoctorOk(output: string, env: Record<string, string | undefined>, runUserDirExists: boolean): boolean {
  const out = output.toLowerCase()
  if (!out.trim()) return false
  if (/\b(broken|denied|failed|failure)\b/.test(out)) return false
  return hasLinuxDesktopSession(env, runUserDirExists)
}

function versionedBinDirs(base: string, suffix: string[]): string[] {
  try {
    if (!existsSync(base)) return []
    return readdirSync(base, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(base, entry.name, ...suffix))
  } catch {
    return []
  }
}

export function computerUseCandidateDirs(home: string, env: Record<string, string | undefined> = {}): string[] {
  const nvmBases = [env.NVM_DIR, join(home, ".nvm"), join(home, "nvm")].filter((b): b is string => Boolean(b))
  const fnmBases = [env.FNM_DIR, join(home, ".local", "share", "fnm"), join(home, ".fnm")].filter((b): b is string => Boolean(b))
  return [
    join(home, ".npm-global", "bin"),
    join(home, ".bun", "bin"),
    join(home, ".local", "share", "pnpm"),
    join(home, ".volta", "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    ...nvmBases.flatMap((base) => versionedBinDirs(join(base, "versions", "node"), ["bin"])),
    ...fnmBases.flatMap((base) => versionedBinDirs(join(base, "node-versions"), ["installation", "bin"])),
  ]
}

export function launcherCommand(binPath: string, runtimePath: string, shebangLine: string | null): string[] {
  return shebangLine?.startsWith("#!") && shebangLine.includes("node") ? [runtimePath, binPath] : [binPath]
}

function binaryNames(): string[] {
  return process.platform === "win32"
    ? ["open-computer-use.cmd", "open-computer-use.exe", "open-computer-use", "ocu.cmd", "ocu"]
    : ["open-computer-use", "ocu"]
}

export class ComputerUseService {
  private launcherPromise: Promise<Launcher | null> | null = null
  private statusCache: { at: number; value: ComputerUseStatus } | null = null

  stopRequested(): boolean {
    return existsSync(COMPUTER_USE_STOP_FILE)
  }

  async resolveLauncher(): Promise<Launcher | null> {
    this.launcherPromise ??= this.resolveLauncherUncached()
    return this.launcherPromise
  }

  async check(): Promise<ComputerUseStatus> {
    if (this.statusCache && Date.now() - this.statusCache.at < 30_000) return this.statusCache.value
    const value = await this.checkUncached()
    this.statusCache = { at: Date.now(), value }
    return value
  }

  private async checkUncached(): Promise<ComputerUseStatus> {
    const launcher = await this.resolveLauncher()
    if (!launcher) {
      return {
        installed: false,
        doctorOk: false,
        detail: `open-computer-use no está instalado. Instala con: npm i -g @opensymph/open-computer-use, define ${COMPUTER_USE_BIN_ENV} con la ruta del binario, o deja que la app lo lance con npx (descarga la primera vez)`,
      }
    }
    const bin = launcher.command.join(" ")
    try {
      const { stdout, stderr } = await exec(launcher.command[0]!, [...launcher.command.slice(1), "doctor"], { timeout: launcher.via === "npx" ? 90_000 : 20_000 })
      const out = `${stdout} ${stderr}`.trim()
      const doctorOk = process.platform === "linux"
        ? isLinuxDoctorOk(out, process.env, this.runUserDirExists())
        : isDoctorOk(out)
      return { installed: true, doctorOk, detail: out.slice(0, 500) || "doctor ejecutado sin salida", bin, command: launcher.command, via: launcher.via }
    } catch (err) {
      const e = err as { stdout?: string; stderr?: string }
      const out = `${e.stdout ?? ""} ${e.stderr ?? ""}`.trim()
      return { installed: true, doctorOk: false, detail: (out || errorMessage(err)).slice(0, 500), bin, command: launcher.command, via: launcher.via }
    }
  }

  private runUserDirExists(): boolean {
    try {
      const uid = typeof process.getuid === "function" ? process.getuid() : null
      return uid !== null && existsSync(join("/run/user", String(uid)))
    } catch {
      return false
    }
  }

  private commandForBin(binPath: string): string[] {
    if (process.platform === "win32") return [binPath]
    try {
      const firstLine = readFileSync(binPath, "utf8").slice(0, 256).split("\n")[0] ?? null
      if (firstLine?.startsWith("#!") && firstLine.includes("node")) {
        let target = binPath
        try {
          target = realpathSync(binPath)
        } catch {
          target = binPath
        }
        return launcherCommand(target, process.execPath, firstLine)
      }
    } catch {
      return [binPath]
    }
    return [binPath]
  }

  private async resolveLauncherUncached(): Promise<Launcher | null> {
    const envBin = process.env[COMPUTER_USE_BIN_ENV]?.trim()
    if (envBin) {
      if (existsSync(envBin)) {
        computerUseLog.info(`binario de Computer Use por ${COMPUTER_USE_BIN_ENV}: ${envBin}`)
        return { command: this.commandForBin(envBin), via: "env" }
      }
      computerUseLog.warn(`${COMPUTER_USE_BIN_ENV} apunta a ${envBin} pero no existe; sigo buscando en PATH y directorios conocidos`)
    }
    for (const name of binaryNames()) {
      const found = await this.which(name)
      if (found) {
        computerUseLog.info(`binario de Computer Use en PATH: ${found}`)
        return { command: this.commandForBin(found), via: "path" }
      }
    }
    const npmGlobalDir = await this.npmGlobalBinDir()
    const dirs = [...(npmGlobalDir ? [{ dir: npmGlobalDir, via: "npm-global" as const }] : []), ...computerUseCandidateDirs(homedir(), process.env).map((dir) => ({ dir, via: "known-dir" as const }))]
    for (const { dir, via } of dirs) {
      for (const name of binaryNames()) {
        const candidate = join(dir, name)
        if (existsSync(candidate)) {
          computerUseLog.info(`binario de Computer Use en ${dir}: ${candidate}`)
          return { command: this.commandForBin(candidate), via }
        }
      }
    }
    const npx = await this.which("npx")
    if (npx) {
      computerUseLog.info(`sin binario local de Computer Use: lo lanzo con npx (${COMPUTER_USE_NPX_PACKAGE})`)
      return { command: [...this.commandForBin(npx), "-y", COMPUTER_USE_NPX_PACKAGE], via: "npx" }
    }
    computerUseLog.warn("open-computer-use no encontrado ni por PATH, ni en directorios conocidos, ni npx")
    return null
  }

  private async npmGlobalBinDir(): Promise<string | null> {
    try {
      const { stdout } = await exec(process.platform === "win32" ? "npm.cmd" : "npm", ["prefix", "-g"], { timeout: 8_000 })
      const prefix = stdout.trim().split("\n")[0]?.trim()
      if (!prefix) return null
      return process.platform === "win32" ? prefix : join(prefix, "bin")
    } catch {
      return null
    }
  }

  private async which(name: string): Promise<string | null> {
    try {
      const { stdout } = await exec(process.platform === "win32" ? "where" : "which", [name], { timeout: 5_000 })
      const first = stdout.trim().split("\n")[0]?.trim()
      return first || null
    } catch {
      return null
    }
  }
}
