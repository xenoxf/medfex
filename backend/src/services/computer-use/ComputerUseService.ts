import { execFile } from "node:child_process"
import { accessSync, constants, existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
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
const INSTALL_SCRIPT_MAX_BYTES = 2 * 1024 * 1024
const INSTALL_SCRIPT_TIMEOUT_MS = 60_000

export type ComputerUseVia = "env" | "path" | "known-dir" | "installed"

export interface ComputerUseStatus {
  installed: boolean
  doctorOk: boolean
  detail: string
  bin?: string
  command?: string[]
  via?: ComputerUseVia
}

export interface ComputerUseLauncher {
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

export function parseCuaDoctorReport(output: string): { ok: boolean; detail: string } | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(output)
  } catch {
    return null
  }
  const probes = (parsed as { probes?: unknown })?.probes
  if (!Array.isArray(probes) || probes.length === 0) return null
  const rows = probes.map((probe) => {
    const p = probe as { status?: unknown; label?: unknown; message?: unknown }
    return {
      status: typeof p.status === "string" ? p.status : "unknown",
      label: typeof p.label === "string" ? p.label : "?",
      message: typeof p.message === "string" ? p.message : "",
    }
  })
  const blockingWarn = (row: { label: string; message: string }) => /display|wayland|x11|at-spi|accessib|screen recording|permission/i.test(`${row.label} ${row.message}`)
  const ok = rows.some((r) => r.status === "ok") && !rows.some((r) => r.status === "error") && !rows.some((r) => r.status === "warn" && blockingWarn(r))
  return { ok, detail: rows.map((r) => `[${r.status}] ${r.label}: ${r.message}`).join("\n") }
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

function isExecutableFile(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false
    if (process.platform === "win32") return /\.(exe|cmd|com)$/i.test(path)
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

async function fetchInstallScript(url: string): Promise<string> {
  const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(INSTALL_SCRIPT_TIMEOUT_MS) })
  if (!res.ok) throw new Error(`instalador de Cua Driver: HTTP ${res.status} en ${url}`)
  const declared = Number(res.headers.get("content-length") ?? 0)
  if (declared > INSTALL_SCRIPT_MAX_BYTES) throw new Error(`instalador de Cua Driver demasiado grande (${declared} bytes) en ${url}`)
  if (!res.body) return res.text()
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > INSTALL_SCRIPT_MAX_BYTES) {
      await reader.cancel().catch(() => undefined)
      throw new Error(`instalador de Cua Driver demasiado grande (>${INSTALL_SCRIPT_MAX_BYTES} bytes) en ${url}`)
    }
    chunks.push(value)
  }
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(merged)
}

export class ComputerUseService {
  private launcherPromise: Promise<ComputerUseLauncher | null> | null = null
  private statusCache: { at: number; value: ComputerUseStatus } | null = null

  stopRequested(): boolean {
    return existsSync(COMPUTER_USE_STOP_FILE)
  }

  async resolveLauncher(): Promise<ComputerUseLauncher | null> {
    if (!this.launcherPromise) {
      const pending = this.resolveLauncherUncached()
      this.launcherPromise = pending
      const resolved = await pending
      if (!resolved && this.launcherPromise === pending) this.launcherPromise = null
      return resolved
    }
    return this.launcherPromise
  }

  async ensureInstalled(): Promise<ComputerUseLauncher | null> {
    const existing = await this.resolveLauncher()
    if (existing) return existing
    const installed = await this.installOfficialDriver()
    if (!installed) return null
    this.launcherPromise = null
    this.statusCache = null
    return this.resolveLauncher()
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
        detail: `cua-driver no está instalado. La app lo instala sola con el instalador oficial al arrancar la primera campaña; a mano: ${process.platform === "win32" ? COMPUTER_USE_INSTALL_URL_WIN : COMPUTER_USE_INSTALL_URL_UNIX} (versión ${COMPUTER_USE_PINNED_VERSION}) o define ${COMPUTER_USE_BIN_ENV} / ${CUA_DRIVER_PATH_ENV} con la ruta del binario`,
      }
    }
    const bin = launcher.command.join(" ")
    const doctorEnv: Record<string, string> = {}
    for (const [key, value] of Object.entries(process.env)) {
      if (typeof value === "string") doctorEnv[key] = value
    }
    doctorEnv.CUA_DRIVER_RS_TELEMETRY_ENABLED = "0"
    try {
      const { stdout, stderr } = await exec(launcher.command[0]!, [...launcher.command.slice(1), "doctor", "--json"], { timeout: 30_000, env: doctorEnv })
      const out = `${stdout} ${stderr}`.trim()
      const report = parseCuaDoctorReport(out)
      if (report) return { installed: true, doctorOk: report.ok, detail: report.detail.slice(0, 800), bin, command: launcher.command, via: launcher.via }
      return { installed: true, doctorOk: isCuaDoctorOk(out), detail: out.slice(0, 800) || "doctor ejecutado sin salida", bin, command: launcher.command, via: launcher.via }
    } catch (err) {
      const e = err as { stdout?: string; stderr?: string; code?: string }
      const out = `${e.stdout ?? ""} ${e.stderr ?? ""}`.trim()
      const report = parseCuaDoctorReport(out)
      if (report) return { installed: true, doctorOk: report.ok, detail: report.detail.slice(0, 800), bin, command: launcher.command, via: launcher.via }
      return { installed: true, doctorOk: false, detail: (out || errorMessage(err)).slice(0, 800), bin, command: launcher.command, via: launcher.via }
    }
  }

  private findInCandidateDirs(home: string): string | null {
    for (const dir of computerUseCandidateDirs(home, process.env)) {
      for (const name of binaryNames()) {
        const candidate = join(dir, name)
        if (isExecutableFile(candidate)) return candidate
      }
    }
    return null
  }

  private async findOnPath(): Promise<string | null> {
    for (const name of binaryNames()) {
      const found = await this.which(name)
      if (found && isExecutableFile(found)) return found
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
    let workDir: string | null = null
    try {
      computerUseLog.info(`sin binario de Cua Driver: lo instalo con el instalador oficial (versión fijada ${COMPUTER_USE_PINNED_VERSION})`)
      workDir = mkdtempSync(join(tmpdir(), "medfex-cua-install-"))
      if (isWin) {
        const script = await fetchInstallScript(COMPUTER_USE_INSTALL_URL_WIN)
        const file = join(workDir, "install.ps1")
        writeFileSync(file, script, { encoding: "utf8", flag: "wx", mode: 0o600 })
        await exec("powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", file, "-NoAutoStart", "-NoPathUpdate", "-NoConnect", "-NoTest"], { timeout: 300_000, env })
      } else {
        const script = await fetchInstallScript(COMPUTER_USE_INSTALL_URL_UNIX)
        const file = join(workDir, "install.sh")
        writeFileSync(file, script, { encoding: "utf8", flag: "wx", mode: 0o600 })
        await exec("bash", [file, "--no-connect", "--no-modify-path", "--no-test"], { timeout: 300_000, env })
      }
    } catch (err) {
      computerUseLog.warn("la autoinstalación de Cua Driver falló; la campaña seguirá sin escritorio", errorMessage(err))
      return false
    } finally {
      if (workDir) rmSync(workDir, { recursive: true, force: true })
    }
    const installed = this.findInCandidateDirs(homedir()) ?? await this.findOnPath()
    if (installed) await this.disableTelemetry(installed)
    return installed !== null
  }

  private async resolveLauncherUncached(): Promise<ComputerUseLauncher | null> {
    const envBins = [
      { name: COMPUTER_USE_BIN_ENV, value: process.env[COMPUTER_USE_BIN_ENV]?.trim() },
      { name: CUA_DRIVER_PATH_ENV, value: process.env[CUA_DRIVER_PATH_ENV]?.trim() },
    ]
    for (const { name, value } of envBins) {
      if (!value) continue
      if (isExecutableFile(value)) {
        computerUseLog.info(`binario de Cua Driver por ${name}: ${value}`)
        return { command: [value], via: "env" }
      }
      computerUseLog.warn(`${name} apunta a ${value} pero no es un ejecutable; sigo buscando en PATH y directorios conocidos`)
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
    computerUseLog.warn("cua-driver no encontrado por env, PATH ni directorios conocidos; check() no instala nada, la instalación ocurre en ensureInstalled() al arrancar una campaña")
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
