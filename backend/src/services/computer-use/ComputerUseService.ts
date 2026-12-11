import { execFile } from "node:child_process"
import { existsSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { homedir, tmpdir } from "node:os"
import { promisify } from "node:util"
import { createLogger, errorMessage } from "../logger.js"

const exec = promisify(execFile)
const computerUseLog = createLogger("computer-use")

export const COMPUTER_USE_STOP_FILE = join(tmpdir(), "medfex-computer-use-stop")
export const COMPUTER_USE_BIN_ENV = "MEDFEX_COMPUTER_USE_BIN"
export const CUA_DRIVER_PATH_ENV = "CUA_DRIVER_PATH"
export const COMPUTER_USE_NO_AUTOINSTALL_ENV = "MEDFEX_COMPUTER_USE_NO_AUTOINSTALL"
export const COMPUTER_USE_PINNED_VERSION = "0.73.7"
export const COMPUTER_USE_INSTALL_URL_UNIX = "https://cua.ai/driver/install.sh"
export const COMPUTER_USE_INSTALL_URL_WIN = "https://cua.ai/driver/install.ps1"

export type ComputerUseVia = "env" | "path" | "known-dir" | "installed"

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

export function isCuaDoctorOk(output: string): boolean {
  if (!output.trim()) return false
  if (/^\[(error|err|fail|failed)\]/im.test(output)) return false
  if (!/^\[ok\s*\]/im.test(output)) return false
  if (/^\[warn\][^\n]*(display|wayland|x11|at-spi|accessibility|screen recording|permission)/im.test(output)) return false
  return true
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
  const localAppData = env.LOCALAPPDATA?.trim() ? env.LOCALAPPDATA : join(home, "AppData", "Local")
  return [
    join(home, ".local", "bin"),
    join(home, ".cua-driver", "packages", "current"),
    join(home, ".npm-global", "bin"),
    join(home, ".bun", "bin"),
    join(home, ".volta", "bin"),
    join(localAppData, "Programs", "Cua", "cua-driver", "bin"),
    "/Applications/CuaDriver.app/Contents/MacOS",
    "/opt/homebrew/bin",
    "/usr/local/bin",
    ...nvmBases.flatMap((base) => versionedBinDirs(join(base, "versions", "node"), ["bin"])),
    ...fnmBases.flatMap((base) => versionedBinDirs(join(base, "node-versions"), ["installation", "bin"])),
  ]
}

function binaryNames(): string[] {
  return process.platform === "win32"
    ? ["cua-driver.exe", "cua-driver.cmd", "cua-driver"]
    : ["cua-driver"]
}

async function fetchInstallScript(url: string): Promise<string> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`instalador de Cua Driver: HTTP ${res.status} en ${url}`)
  return res.text()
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
        detail: `cua-driver no está instalado y la autoinstalación no pudo completarse. Instala con el instalador oficial (${process.platform === "win32" ? COMPUTER_USE_INSTALL_URL_WIN : COMPUTER_USE_INSTALL_URL_UNIX}) o define ${COMPUTER_USE_BIN_ENV} / ${CUA_DRIVER_PATH_ENV} con la ruta del binario`,
      }
    }
    const bin = launcher.command.join(" ")
    try {
      const { stdout, stderr } = await exec(launcher.command[0]!, [...launcher.command.slice(1), "doctor"], { timeout: 30_000 })
      const out = `${stdout} ${stderr}`.trim()
      return { installed: true, doctorOk: isCuaDoctorOk(out), detail: out.slice(0, 800) || "doctor ejecutado sin salida", bin, command: launcher.command, via: launcher.via }
    } catch (err) {
      const e = err as { stdout?: string; stderr?: string }
      const out = `${e.stdout ?? ""} ${e.stderr ?? ""}`.trim()
      return { installed: true, doctorOk: isCuaDoctorOk(out), detail: (out || errorMessage(err)).slice(0, 800), bin, command: launcher.command, via: launcher.via }
    }
  }

  private findInCandidateDirs(home: string): string | null {
    for (const dir of computerUseCandidateDirs(home, process.env)) {
      for (const name of binaryNames()) {
        const candidate = join(dir, name)
        if (existsSync(candidate)) return candidate
      }
    }
    return null
  }

  private async findOnPath(): Promise<string | null> {
    for (const name of binaryNames()) {
      const found = await this.which(name)
      if (found) return found
    }
    return null
  }

  private async disableTelemetry(binPath: string): Promise<void> {
    try {
      await exec(binPath, ["telemetry", "disable"], { timeout: 30_000 })
    } catch (err) {
      computerUseLog.warn("no se pudo desactivar la telemetría de Cua Driver tras instalarlo", errorMessage(err))
    }
  }

  private async installOfficialDriver(): Promise<boolean> {
    if (process.env[COMPUTER_USE_NO_AUTOINSTALL_ENV]?.trim() === "1") return false
    const isWin = process.platform === "win32"
    const env: Record<string, string> = {}
    for (const [key, value] of Object.entries(process.env)) {
      if (typeof value === "string") env[key] = value
    }
    env.CUA_DRIVER_RS_VERSION = COMPUTER_USE_PINNED_VERSION
    env.CUA_DRIVER_RS_TELEMETRY_ENABLED = "0"
    try {
      computerUseLog.info(`sin binario de Cua Driver: lo instalo con el instalador oficial (versión fijada ${COMPUTER_USE_PINNED_VERSION})`)
      if (isWin) {
        const script = await fetchInstallScript(COMPUTER_USE_INSTALL_URL_WIN)
        const file = join(tmpdir(), `medfex-cua-driver-install-${process.pid}.ps1`)
        writeFileSync(file, script, "utf8")
        await exec("powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", file], { timeout: 300_000, env })
      } else {
        const script = await fetchInstallScript(COMPUTER_USE_INSTALL_URL_UNIX)
        const file = join(tmpdir(), `medfex-cua-driver-install-${process.pid}.sh`)
        writeFileSync(file, script, "utf8")
        await exec("bash", [file, "--no-connect", "--no-modify-path", "--no-test"], { timeout: 300_000, env })
      }
    } catch (err) {
      computerUseLog.warn("la autoinstalación de Cua Driver falló; la campaña seguirá sin escritorio", errorMessage(err))
      return false
    }
    const installed = this.findInCandidateDirs(homedir()) ?? await this.findOnPath()
    if (installed) await this.disableTelemetry(installed)
    return installed !== null
  }

  private async resolveLauncherUncached(): Promise<Launcher | null> {
    const envBins = [
      { name: COMPUTER_USE_BIN_ENV, value: process.env[COMPUTER_USE_BIN_ENV]?.trim() },
      { name: CUA_DRIVER_PATH_ENV, value: process.env[CUA_DRIVER_PATH_ENV]?.trim() },
    ]
    for (const { name, value } of envBins) {
      if (!value) continue
      if (existsSync(value)) {
        computerUseLog.info(`binario de Cua Driver por ${name}: ${value}`)
        return { command: [value], via: "env" }
      }
      computerUseLog.warn(`${name} apunta a ${value} pero no existe; sigo buscando en PATH y directorios conocidos`)
    }
    const onPath = await this.findOnPath()
    if (onPath) {
      computerUseLog.info(`binario de Cua Driver en PATH: ${onPath}`)
      return { command: [onPath], via: "path" }
    }
    const home = homedir()
    const inKnownDir = this.findInCandidateDirs(home)
    if (inKnownDir) {
      computerUseLog.info(`binario de Cua Driver en directorio conocido: ${inKnownDir}`)
      return { command: [inKnownDir], via: "known-dir" }
    }
    if (await this.installOfficialDriver()) {
      const installedPath = this.findInCandidateDirs(home) ?? await this.findOnPath()
      if (installedPath) {
        computerUseLog.info(`Cua Driver instalado por la app: ${installedPath}`)
        return { command: [installedPath], via: "installed" }
      }
    }
    computerUseLog.warn("cua-driver no encontrado ni por env, PATH o directorios conocidos, y la autoinstalación no lo dejó disponible")
    return null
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
