import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { WorkspaceService } from "../src/services/promotion/WorkspaceService.js"
import { CampaignStore } from "../src/services/promotion/CampaignStore.js"
import { DraftService } from "../src/services/promotion/DraftService.js"
import { AccountService } from "../src/services/promotion/AccountService.js"
import { AuditService } from "../src/services/promotion/AuditService.js"
import { NotificationService } from "../src/services/promotion/NotificationService.js"
import { ScheduleService } from "../src/services/promotion/ScheduleService.js"
import { VaultService } from "../src/services/promotion/VaultService.js"
import { ChannelCatalogService } from "../src/services/promotion/ChannelCatalogService.js"
import { CatalogFreshnessService } from "../src/services/promotion/GrowthServices.js"
import { LandingService } from "../src/services/landing/LandingService.js"
import { isCuaDoctorOk, parseCuaDoctorReport, ComputerUseService, COMPUTER_USE_BIN_ENV, CUA_DRIVER_PATH_ENV, COMPUTER_USE_NO_AUTOINSTALL_ENV, computerUseCandidateDirs } from "../src/services/computer-use/ComputerUseService.js"
import { chmodSync, writeFileSync as writeTextSync } from "node:fs"
import { EventService } from "../src/services/opencode/EventService.js"
import { promotionRoutes } from "../src/routes/promotionRoutes.js"
import { ConfigService } from "../src/services/config/ConfigService.js"

function tmp() {
  return mkdtempSync(join(tmpdir(), "medfex-audit-"))
}
function setup() {
  const dir = tmp()
  const campaignsDir = join(dir, "campaigns")
  const store = new CampaignStore(campaignsDir)
  const ws = new WorkspaceService(campaignsDir)
  const campaign = store.save(ws.createWorkspace({ prompt: "promociona mi app", appName: "AuditApp" }))
  return { dir, campaignsDir, store, ws, campaign }
}

test("CampaignStore.get exige el id completo (sin prefijos ni vacío)", () => {
  const { store, campaign } = setup()
  assert.equal(store.get(campaign.id).id, campaign.id)
  assert.throws(() => store.get(""), /no encontrado/)
  assert.throws(() => store.get(campaign.id.slice(0, 3)), /no encontrado/)
  assert.throws(() => store.get(`../${campaign.id}`), /no encontrado/)
})

test("DraftService bloquea path traversal en channelID y draftID", () => {
  const { store, campaign } = setup()
  const drafts = new DraftService(store)
  assert.throws(() => drafts.create(campaign.id, { channelID: "../pwned", title: "t", body: "b" }))
  assert.throws(() => drafts.create(campaign.id, { channelID: "a/b", title: "t", body: "b" }))
  assert.equal(existsSync(join(campaign.workspaceDir, "pwned.md")), false)
  assert.throws(() => drafts.get(campaign.id, "../../manifest"))
  const ok = drafts.create(campaign.id, { channelID: "product-hunt", title: "t", body: "b" })
  assert.equal(drafts.get(campaign.id, ok.id).id, ok.id)
  const patched = drafts.update(campaign.id, ok.id, { id: "../../pwned", campaignID: "otra", title: "nuevo" } as never)
  assert.equal(patched.id, ok.id)
  assert.equal(patched.campaignID, campaign.id)
  assert.equal(patched.title, "nuevo")
})

test("DraftService.list ignora JSON corruptos en vez de caerse", () => {
  const { store, campaign } = setup()
  const drafts = new DraftService(store)
  drafts.create(campaign.id, { channelID: "devhunt", title: "t", body: "b" })
  writeFileSync(join(campaign.workspaceDir, "drafts", "broken.json"), "{nope")
  assert.equal(drafts.list(campaign.id).length, 1)
})

test("AccountService: un .accounts.json corrupto se respalda, no se pisa en silencio", () => {
  const { store, campaign } = setup()
  const accounts = new AccountService(store)
  accounts.register(campaign.id, { channelID: "devhunt", username: "u1", password: "pw1" })
  writeFileSync(join(campaign.workspaceDir, ".accounts.json"), "{corrupt")
  accounts.register(campaign.id, { channelID: "devhunt", username: "u2", password: "pw2" })
  const backups = readdirSync(campaign.workspaceDir).filter((f) => f.startsWith(".accounts.json.corrupt-"))
  assert.equal(backups.length, 1)
  assert.equal(readFileSync(join(campaign.workspaceDir, backups[0]!), "utf8"), "{corrupt")
  assert.equal(accounts.list(campaign.id)[0]?.username, "u2")
})

test("AuditService.list salta líneas corruptas", () => {
  const dir = tmp()
  const audit = new AuditService(dir)
  audit.record({ action: "a" })
  const raw = readFileSync(join(dir, "audit.jsonl"), "utf8")
  writeFileSync(join(dir, "audit.jsonl"), raw + "{bad json\n")
  audit.record({ action: "b" })
  assert.deepEqual(audit.list().map((e) => e.action), ["a", "b"])
})

test("NotificationService: limit 0 devuelve 0 y un corrupto se respalda", () => {
  const dir = tmp()
  const notif = new NotificationService(dir)
  notif.notify({ title: "t", body: "b", kind: "info" })
  assert.equal(notif.list({ limit: 0 }).length, 0)
  writeFileSync(join(dir, "notifications.json"), "{corrupt")
  assert.equal(notif.list().length, 0)
  assert.ok(readdirSync(dir).some((f) => f.startsWith("notifications.json.corrupt-")))
  notif.notify({ title: "t2", body: "b", kind: "info" })
  assert.equal(notif.list().length, 1)
})

test("ScheduleService: valida kind/fechas y respalda schedules.json corrupto", () => {
  const { dir, store, campaign } = setup()
  const svc = new ScheduleService({
    dataDir: dir,
    campaigns: store,
    sessions: { prompt: async () => {} } as never,
    notifications: new NotificationService(dir),
    audit: new AuditService(dir),
  })
  assert.throws(() => svc.create(campaign.id, { kind: "nope" } as never))
  assert.throws(() => svc.create(campaign.id, { kind: "repost", recurDays: -1 }))
  writeFileSync(join(dir, "schedules.json"), "{corrupt")
  assert.equal(svc.list().length, 0)
  assert.ok(readdirSync(dir).some((f) => f.startsWith("schedules.json.corrupt-")))
})

test("VaultService rechaza una clave corrupta/corta al cargar (no al cifrar)", () => {
  const dir = tmp()
  writeFileSync(join(dir, "vault.key"), Buffer.from("short").toString("base64"))
  assert.throws(() => new VaultService(dir), /vault\.key|32 bytes/)
})

test("ChannelCatalogService: 'available'/'capital' no puntúan como IA/devtools", () => {
  const catalog = new ChannelCatalogService()
  const base = new Map(catalog.recommend({ prompt: "una herramienta neutra" }, 999).map((c) => [c.id, c.score]))
  const noisy = new Map(catalog.recommend({ prompt: "a tool available for teams, needs capital letters" }, 999).map((c) => [c.id, c.score]))
  for (const id of ["futurepedia", "theresanaiforthat", "hacker-news", "devhunt"]) {
    assert.equal(noisy.get(id), base.get(id), `${id} no debería subir sin mención real`)
  }
  const ai = new Map(catalog.recommend({ prompt: "una app de IA generativa" }, 999).map((c) => [c.id, c.score]))
  assert.ok((ai.get("futurepedia") ?? 0) > (base.get("futurepedia") ?? 0))
})

test("LandingService: el CTA solo admite http(s)/mailto/relativo seguro", () => {
  const { store, ws, campaignsDir } = setup()
  const landing = new LandingService({ campaigns: store, sessions: {} as never, mcp: {} as never, connectors: {} as never })
  const evil = store.save(ws.createWorkspace({ prompt: "p", appName: "Evil", appUrl: "javascript:alert(1)", websiteMode: "create" }))
  const html = readFileSync(join(landing.generate(evil.id).localDir, "index.html"), "utf8")
  assert.equal(html.includes('href="javascript:alert(1)"'), false)
  const good = store.save(new WorkspaceService(campaignsDir).createWorkspace({ prompt: "p", appName: "Good", appUrl: "https://example.com/app", websiteMode: "create" }))
  const html2 = readFileSync(join(landing.generate(good.id).localDir, "index.html"), "utf8")
  assert.match(html2, /href="https:\/\/example\.com\/app"/)
})

test("ComputerUse isCuaDoctorOk: probes [ok] sin errores ni warns bloqueantes cuentan como ok", () => {
  const okOut = "[ok  ] binary: cua-driver 0.73.7 (x86_64-linux)\n[ok  ] install dir: /home/x/.cua-driver/packages/releases/0.73.7-x86_64-unknown-linux-gnu/cua-driver\n[ok  ] home dir: /home/x/.cua-driver (1 release dir cached)\n"
  assert.equal(isCuaDoctorOk(okOut), true)
  assert.equal(isCuaDoctorOk(okOut + "[warn] update available: 0.74.0\n"), true)
  assert.equal(isCuaDoctorOk(okOut + "[warn] display server: neither DISPLAY nor WAYLAND_DISPLAY set — window-driving tools will fail\n"), false)
  assert.equal(isCuaDoctorOk(okOut + "[warn] AT-SPI: accessibility bus not reachable\n"), false)
  assert.equal(isCuaDoctorOk("[error] binary: not found\n"), false)
  assert.equal(isCuaDoctorOk("permission broken: accessibility denied"), false)
  assert.equal(isCuaDoctorOk(""), false)
})

test("ComputerUse parseCuaDoctorReport: el JSON de doctor manda sobre el texto", () => {
  const okJson = JSON.stringify({ ok: true, probes: [{ label: "binary", message: "cua-driver 0.73.7", status: "ok" }, { label: "home dir", message: "/home/x/.cua-driver", status: "ok" }] })
  assert.equal(parseCuaDoctorReport(okJson)?.ok, true)
  const headlessJson = JSON.stringify({ ok: true, probes: [{ label: "binary", message: "cua-driver 0.73.7", status: "ok" }, { label: "display server", message: "neither DISPLAY nor WAYLAND_DISPLAY set", status: "warn" }, { label: "AT-SPI", message: "accessibility bus not reachable", status: "warn" }] })
  const headless = parseCuaDoctorReport(headlessJson)
  assert.equal(headless?.ok, false)
  assert.ok(headless?.detail.includes("[warn] AT-SPI"))
  const withUpdate = parseCuaDoctorReport(JSON.stringify({ probes: [{ label: "binary", message: "cua-driver 0.73.7", status: "ok" }, { label: "update", message: "0.74.0 available", status: "warn" }] }))
  assert.equal(withUpdate?.ok, true)
  const withError = parseCuaDoctorReport(JSON.stringify({ probes: [{ label: "binary", message: "boom", status: "error" }] }))
  assert.equal(withError?.ok, false)
  assert.equal(parseCuaDoctorReport("no es json"), null)
  assert.equal(parseCuaDoctorReport("{}"), null)
})

function writeFakeCuaDoctor(dir: string): string {
  const fake = join(dir, "cua-driver-fake")
  const argsFile = join(dir, "doctor-args.txt")
  const json = `{"probes":[{"label":"binary","message":"cua-driver 0.73.7","status":"ok"},{"label":"home dir","message":"ok","status":"ok"}]}`
  writeTextSync(fake, ["#!/bin/sh", `echo "$@" > '${argsFile}'`, `printf '%s' '${json}'`, ""].join("\n"))
  chmodSync(fake, 0o755)
  return fake
}

test("ComputerUseService.check: resuelve el binario por MEDFEX_COMPUTER_USE_BIN y por CUA_DRIVER_PATH, y pide doctor --json", async () => {
  if (process.platform === "win32") return
  const dir = tmp()
  const fake = writeFakeCuaDoctor(dir)
  const prevEnv = process.env[COMPUTER_USE_BIN_ENV]
  const prevCuaPath = process.env[CUA_DRIVER_PATH_ENV]
  try {
    process.env[COMPUTER_USE_BIN_ENV] = fake
    delete process.env[CUA_DRIVER_PATH_ENV]
    const byMedfex = await new ComputerUseService().check()
    assert.equal(byMedfex.installed, true)
    assert.equal(byMedfex.via, "env")
    assert.deepEqual(byMedfex.command, [fake])
    assert.equal(byMedfex.doctorOk, true)
    delete process.env[COMPUTER_USE_BIN_ENV]
    process.env[CUA_DRIVER_PATH_ENV] = fake
    const byCuaPath = await new ComputerUseService().check()
    assert.equal(byCuaPath.installed, true)
    assert.equal(byCuaPath.via, "env")
    assert.deepEqual(byCuaPath.command, [fake])
    assert.equal(byCuaPath.doctorOk, true)
    assert.equal(readFileSync(join(dir, "doctor-args.txt"), "utf8").trim(), "doctor --json")
  } finally {
    if (prevEnv === undefined) delete process.env[COMPUTER_USE_BIN_ENV]
    else process.env[COMPUTER_USE_BIN_ENV] = prevEnv
    if (prevCuaPath === undefined) delete process.env[CUA_DRIVER_PATH_ENV]
    else process.env[CUA_DRIVER_PATH_ENV] = prevCuaPath
  }
})

test("ComputerUseService: un fallo de resolución no se cachea; al definir el binario después, resuelve", async () => {
  if (process.platform === "win32") return
  if (process.platform === "darwin" && existsSync("/Applications/CuaDriver.app/Contents/MacOS/cua-driver")) return
  const dir = tmp()
  const fake = writeFakeCuaDoctor(dir)
  const emptyHome = tmp()
  const saved = {
    HOME: process.env.HOME,
    PATH: process.env.PATH,
    bin: process.env[COMPUTER_USE_BIN_ENV],
    cuaPath: process.env[CUA_DRIVER_PATH_ENV],
    noInstall: process.env[COMPUTER_USE_NO_AUTOINSTALL_ENV],
  }
  const restore = (key: string, value: string | undefined) => {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  try {
    process.env.HOME = emptyHome
    process.env.PATH = join(emptyHome, "bin")
    delete process.env[COMPUTER_USE_BIN_ENV]
    delete process.env[CUA_DRIVER_PATH_ENV]
    process.env[COMPUTER_USE_NO_AUTOINSTALL_ENV] = "1"
    const svc = new ComputerUseService()
    assert.equal(await svc.resolveLauncher(), null)
    assert.equal(await svc.ensureInstalled(), null)
    process.env[COMPUTER_USE_BIN_ENV] = fake
    const retried = await svc.resolveLauncher()
    assert.deepEqual(retried?.command, [fake])
    assert.equal(retried?.via, "env")
  } finally {
    restore("HOME", saved.HOME)
    restore("PATH", saved.PATH)
    restore(COMPUTER_USE_BIN_ENV, saved.bin)
    restore(CUA_DRIVER_PATH_ENV, saved.cuaPath)
    restore(COMPUTER_USE_NO_AUTOINSTALL_ENV, saved.noInstall)
  }
})

test("ComputerUse dirs: incluye las rutas donde instala Cua Driver en cada SO", () => {
  const dirs = computerUseCandidateDirs("/home/test")
  assert.ok(dirs.includes(join("/home/test", ".local", "bin")))
  assert.ok(dirs.includes(join("/home/test", ".cua-driver", "packages", "current")))
  assert.ok(dirs.includes("/Applications/CuaDriver.app/Contents/MacOS"))
  assert.ok(dirs.includes("/opt/homebrew/bin"))
  assert.ok(dirs.includes("/usr/local/bin"))
})

test("CatalogFreshnessService chequea en paralelo (no en serie)", async () => {
  const dir = tmp()
  const channels = Array.from({ length: 8 }, (_, i) => ({ id: `c${i}`, url: `https://example.com/${i}` }))
  const catalog = { list: () => channels } as never
  const originalFetch = globalThis.fetch
  globalThis.fetch = (async () => {
    await new Promise((r) => setTimeout(r, 80))
    return { status: 200, body: { cancel: async () => {} } }
  }) as never
  try {
    const svc = new CatalogFreshnessService(dir, catalog)
    const start = Date.now()
    const results = await svc.check(true)
    const elapsed = Date.now() - start
    assert.equal(results.length, 8)
    assert.ok(results.every((r) => r.ok))
    assert.ok(elapsed < 400, `8 checks de 80ms en serie serían >=640ms; tardó ${elapsed}ms`)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test("EventService: un listener lento no bloquea a los demás ni el stream", async () => {
  const fake = {
    ensure: async () => ({
      events: {
        subscribe: async function* (_location: unknown, opts?: { signal?: AbortSignal }) {
          yield { type: "one" }
          yield { type: "two" }
          await new Promise((_resolve, reject) => {
            opts?.signal?.addEventListener("abort", () => reject(new Error("aborted")))
          })
        },
      },
    }),
  }
  const svc = new EventService(fake as never)
  const fastReceived: string[] = []
  let slowCalls = 0
  svc.on(async () => {
    slowCalls++
    if (slowCalls === 1) await new Promise((r) => setTimeout(r, 300))
  })
  svc.on((e) => {
    fastReceived.push(String((e.event as { type?: string }).type))
  })
  await svc.start()
  const deadline = Date.now() + 1500
  while (fastReceived.length < 2 && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 10))
  }
  await svc.stop()
  assert.deepEqual(fastReceived, ["one", "two"])
})

test("ConfigService: token de entorno vacío no deja el Bearer vacío; puerto y logLevel inválidos caen a defaults", () => {
  const dir = tmp()
  const prev = { token: process.env.MEDFEX_BACKEND_TOKEN, port: process.env.MEDFEX_BACKEND_PORT, level: process.env.MEDFEX_LOG_LEVEL }
  process.env.MEDFEX_BACKEND_TOKEN = ""
  process.env.MEDFEX_BACKEND_PORT = "abc"
  process.env.MEDFEX_LOG_LEVEL = "verboso"
  try {
    const { config } = new ConfigService({ dataDir: dir })
    assert.ok(config.token.length >= 32)
    assert.equal(config.port, 47631)
    assert.equal(config.logLevel, "warn")
  } finally {
    if (prev.token === undefined) delete process.env.MEDFEX_BACKEND_TOKEN; else process.env.MEDFEX_BACKEND_TOKEN = prev.token
    if (prev.port === undefined) delete process.env.MEDFEX_BACKEND_PORT; else process.env.MEDFEX_BACKEND_PORT = prev.port
    if (prev.level === undefined) delete process.env.MEDFEX_LOG_LEVEL; else process.env.MEDFEX_LOG_LEVEL = prev.level
  }
})

test("promotionRoutes: /channels/health va antes de /channels/:channelID", () => {
  const patterns = promotionRoutes({} as never).map((r) => `${r.method} ${r.pattern}`)
  const health = patterns.indexOf("GET /api/promotion/channels/health")
  const byId = patterns.indexOf("GET /api/promotion/channels/:channelID")
  assert.ok(health >= 0 && byId >= 0 && health < byId, `health=${health} byId=${byId}`)
})
