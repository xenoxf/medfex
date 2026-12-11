import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import type { BackendConfig } from "../../types/config.js"
import type { OpenCodeHostService } from "../opencode/OpenCodeHostService.js"
import type { McpService } from "../opencode/McpService.js"
import type { BrowserService } from "../browser/BrowserService.js"
import type { ComputerUseService } from "../computer-use/ComputerUseService.js"
import type { WorkspaceService } from "./WorkspaceService.js"
import type { ScheduleService } from "./ScheduleService.js"
import type { SttService } from "../stt/SttService.js"
import { createLogger, errorMessage } from "../logger.js"

const doctorLog = createLogger("doctor")

const exec = promisify(execFile)

export interface DoctorCheck {
  id: string
  label: string
  status: "ok" | "warn" | "error"
  detail: string
  fix?: string
}

export interface DoctorReport {
  ok: boolean
  checks: DoctorCheck[]
  generatedAt: number
}

export class DoctorService {
  constructor(private readonly deps: {
    config: BackendConfig
    hosts: OpenCodeHostService
    mcp: McpService
    browser: BrowserService
    computerUse: ComputerUseService
    workspaces: WorkspaceService
    schedules: ScheduleService
    stt: SttService
  }) {}

  async run(): Promise<DoctorReport> {
    doctorLog.info("ejecutando el doctor del entorno")
    const checks: DoctorCheck[] = []
    const push = (c: DoctorCheck) => {
      checks.push(c)
      if (c.status === "error") doctorLog.error(`check ${c.id}: ${c.label} -> ERROR (${c.detail})`)
      else if (c.status === "warn") doctorLog.warn(`check ${c.id}: ${c.label} -> WARN (${c.detail})`)
      else doctorLog.debug(`check ${c.id}: ${c.label} -> ok (${c.detail})`)
    }

    push({ id: "node", label: "Node.js", status: "ok", detail: process.version })

    const bunPath = await this.which("bun")
    push(bunPath
      ? { id: "bun", label: "Bun (sidecar único)", status: "ok", detail: bunPath }
      : { id: "bun", label: "Bun (sidecar único)", status: "warn", detail: "No encontrado; el sidecar usa wrapper Node", fix: "Instala Bun: https://bun.sh (permite binario único sin Node en PATH)" })

    const browsersDir = join(homedir(), ".cache", "ms-playwright")
    const browsersInstalled = existsSync(browsersDir)
    const browser = await this.deps.browser.check()
    push({
      id: "playwright",
      label: "Playwright (MCP navegador)",
      status: browser.playwrightMcp ? (browsersInstalled || process.platform === "darwin" || process.platform === "win32" ? "ok" : "warn") : "error",
      detail: browsersInstalled ? "Browsers instalados en caché" : browser.detail,
      fix: browsersInstalled ? undefined : "Ejecuta: npx playwright install chromium",
    })

    const cu = await this.deps.computerUse.check()
    const cuFix = !cu.installed
      ? "Este diagnóstico no instala nada; la app instala Cua Driver al arrancar la primera campaña. A mano (versión 0.73.7, sin conectar otros agentes ni telemetría): macOS/Linux `CUA_DRIVER_RS_VERSION=0.73.7 bash -c \"$(curl -fsSL https://cua.ai/driver/install.sh)\" -- --no-connect --no-modify-path --no-test`, Windows (PowerShell) `$env:CUA_DRIVER_RS_VERSION='0.73.7'; irm https://cua.ai/driver/install.ps1 | iex` — o define MEDFEX_COMPUTER_USE_BIN / CUA_DRIVER_PATH"
      : process.platform === "darwin"
        ? "Ejecuta `cua-driver permissions grant` y concede Accessibility y Screen Recording a CuaDriver.app (no a la terminal); si el doctor avisa de copias extra de CuaDriver.app o de permisos de otra ruta, ejecuta `cua-driver doctor --fix`"
        : process.platform === "win32"
          ? "Inicia sesión en el escritorio interactivo de Windows y revisa `cua-driver doctor`"
          : "Abre la app desde una sesión de escritorio con DISPLAY o Wayland y AT-SPI2/D-Bus activos, y revisa `cua-driver doctor`"
    push({
      id: "computer-use",
      label: "Computer Use (Cua Driver)",
      status: cu.installed ? (cu.doctorOk ? "ok" : "warn") : "warn",
      detail: cu.bin ? `${cu.detail} · bin: ${cu.bin}` : cu.detail,
      fix: cu.installed && cu.doctorOk ? undefined : cuFix,
    })

    try {
      const info = await this.deps.hosts.serverInfo()
      push({ id: "opencode", label: "Host OpenCode (SDK)", status: "ok", detail: `v${(info as { version?: string }).version ?? "?"} · auto-permiso ${this.deps.config.autoPermission ? "ON" : "OFF"}` })
    } catch (err) {
      push({ id: "opencode", label: "Host OpenCode (SDK)", status: "error", detail: err instanceof Error ? err.message : "host no responde" })
    }

    try {
      const models = await (await this.deps.hosts.ensure()).model.list(undefined, { signal: AbortSignal.timeout(30_000) })
      const count = (models.data ?? []).length
      push({ id: "models", label: "Modelos conectados", status: count > 0 ? "ok" : "warn", detail: `${count} modelos disponibles`, fix: count ? undefined : "Conecta un provider en OpenCode (opencode auth)" })
    } catch (err) {
      push({ id: "models", label: "Modelos conectados", status: "warn", detail: `No se pudieron listar modelos: ${errorMessage(err)}` })
    }

    try {
      const mcp = await this.deps.mcp.list()
      const names = (mcp.data ?? []).map((m: { name?: string }) => m.name).join(", ") || "(ninguno conectado)"
      push({ id: "mcp", label: "MCPs en el Location por defecto", status: "ok", detail: names })
    } catch (err) {
      push({ id: "mcp", label: "MCPs", status: "warn", detail: `Sin catálogo MCP todavía (se carga por campaña): ${errorMessage(err)}` })
    }

    const template = this.deps.workspaces.findTemplateDir()
    push(template
      ? { id: "template", label: "Plantilla .opencode", status: "ok", detail: template }
      : { id: "template", label: "Plantilla .opencode", status: "error", detail: "No encontrada (promoter/skills no existirían en campañas)", fix: "Define MEDFEX_TEMPLATE_DIR a la carpeta .opencode del proyecto" })

    const pending = this.deps.schedules.list().filter((j) => j.status === "pending").length
    push({ id: "schedules", label: "Calendario de campañas", status: "ok", detail: `${pending} jobs pendientes` })

    try {
      const stt = await this.deps.stt.status()
      push({
        id: "stt",
        label: "Dictado por voz (STT local)",
        status: stt.available ? "ok" : "warn",
        detail: stt.detail,
        fix: stt.available ? undefined : "Ejecuta scripts/install-stt.sh (whisper.cpp + modelo) o define MEDFEX_WHISPER_BIN/MEDFEX_WHISPER_MODEL",
      })
    } catch (err) {
      push({ id: "stt", label: "Dictado por voz (STT local)", status: "warn", detail: `No se pudo comprobar el motor de voz: ${errorMessage(err)}`, fix: "Ejecuta scripts/install-stt.sh" })
    }

    const report = { ok: checks.every((c) => c.status !== "error"), checks, generatedAt: Date.now() }
    doctorLog.info(`doctor terminado ok=${report.ok}: ${checks.filter((c) => c.status === "ok").length} ok, ${checks.filter((c) => c.status === "warn").length} warn, ${checks.filter((c) => c.status === "error").length} error`)
    return report
  }

  private async which(name: string): Promise<string | null> {
    try {
      const { stdout } = await exec(process.platform === "win32" ? "where" : "which", [name], { timeout: 5_000 })
      return stdout.trim().split("\n")[0] ?? null
    } catch {
      return null
    }
  }
}
