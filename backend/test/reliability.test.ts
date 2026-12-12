import { test } from "node:test"
import assert from "node:assert/strict"
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { RequestDispatcher } from "../src/transport/RequestDispatcher.js"
import { promotionRoutes } from "../src/routes/promotionRoutes.js"
import { createContainer } from "../src/container.js"
import { AppError, badRequest, toAppError, toJsonSafe } from "../src/services/errors.js"
import { writeFileAtomicSync } from "../src/services/jsonStore.js"
import { CampaignStore } from "../src/services/promotion/CampaignStore.js"
import { DraftService } from "../src/services/promotion/DraftService.js"
import { SessionService } from "../src/services/opencode/SessionService.js"
import { McpService } from "../src/services/opencode/McpService.js"
import { FileService } from "../src/services/opencode/FileService.js"
import { PromotionService } from "../src/services/promotion/PromotionService.js"
import { CampaignBudgetService } from "../src/services/promotion/GrowthServices.js"
import { AuditService } from "../src/services/promotion/AuditService.js"
import { ScheduleService } from "../src/services/promotion/ScheduleService.js"
import { NotificationService } from "../src/services/promotion/NotificationService.js"
import { LandingService } from "../src/services/landing/LandingService.js"
import { ConnectorService } from "../src/services/landing/ConnectorService.js"
import { ApiServer } from "../src/http/ApiServer.js"
import { IpcServer } from "../src/transport/IpcServer.js"
import { MAX_BODY_BYTES, MAX_IPC_FRAME_CHARS } from "../src/transport/limits.js"
import { PassThrough } from "node:stream"
import { createServer, type AddressInfo } from "node:net"
import type { BackendConfig } from "../src/types/config.js"

const fakeConfig: BackendConfig = {
  transport: "ipc",
  port: 0,
  host: "127.0.0.1",
  token: "unused",
  dataDir: "/tmp",
  databasePath: "/tmp/x.db",
  campaignsDir: "/tmp/campaigns",
  logLevel: "warn",
  autoPermission: true,
  requireApprovalBeforePublish: false,
}

test("dispatcher: URI malformada -> 400, método incorrecto -> 405, body no objeto -> 400", async () => {
  const d = new RequestDispatcher(fakeConfig, [
    { method: "GET", pattern: "/api/cosas/:id", handler: () => ({ ok: true }) },
    { method: "POST", pattern: "/api/cosas", handler: () => ({ ok: true }) },
  ])
  const badUri = await d.dispatch({ method: "GET", path: "/api/cosas/%E0%A4%A" })
  assert.equal(badUri.status, 400)
  assert.equal((badUri.payload as any).error.code, "BAD_REQUEST")

  const wrong = await d.dispatch({ method: "DELETE", path: "/api/cosas/abc" })
  assert.equal(wrong.status, 405)
  assert.equal((wrong.payload as any).error.code, "METHOD_NOT_ALLOWED")

  for (const body of [[1, 2], "texto", 42] as unknown[]) {
    const res = await d.dispatch({ method: "POST", path: "/api/cosas", body })
    assert.equal(res.status, 400, `body=${JSON.stringify(body)}`)
  }
  const missing = await d.dispatch({ method: "GET", path: "/api/nope" })
  assert.equal(missing.status, 404)
})

test("errors: toAppError sanitiza 5xx y conserva AppError y 4xx del SDK", () => {
  const leak = toAppError(new Error("ENOENT: open '/home/user/.local/share/medfex/secrets.db' failed"))
  assert.equal(leak.status, 500)
  assert.equal(leak.code, "INTERNAL_ERROR")
  assert.ok(!leak.message.includes("secrets.db"), "el mensaje 5xx no debe filtrar rutas internas")

  const own = badRequest("petición mala")
  assert.equal(toAppError(own), own)

  const sdk404 = toAppError(Object.assign(new Error("la sesión no existe"), { status: 404, code: "NOT_FOUND" }))
  assert.equal(sdk404.status, 404)
  assert.equal(sdk404.message, "la sesión no existe")
})

test("errors: toJsonSafe tolera ciclos, fechas, bigint y Uint8Array", async () => {
  const circular: any = { name: "x" }
  circular.self = circular
  const out = toJsonSafe({ circular, when: new Date("2026-01-02T03:04:05.000Z"), big: 10n, bytes: new Uint8Array([1, 2]) }) as any
  assert.equal(out.circular.self, "[Circular]")
  assert.equal(out.when, "2026-01-02T03:04:05.000Z")
  assert.equal(out.big, "10")
  assert.equal(out.bytes.byteLength, 2)
  assert.doesNotThrow(() => JSON.stringify(out))

  const d = new RequestDispatcher(fakeConfig, [
    { method: "GET", pattern: "/api/circular", handler: () => circular },
  ])
  const res = await d.dispatch({ method: "GET", path: "/api/circular" })
  assert.equal(res.status, 200)
  assert.doesNotThrow(() => JSON.stringify(res.payload))
})

test("promotionRoutes: canal y conector desconocidos -> 404 (no 200 con error)", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "medfex-reliability-"))
  const container = createContainer({
    dataDir,
    campaignsDir: join(dataDir, "campaigns"),
    databasePath: join(dataDir, "test.db"),
    token: "token-de-test-con-longitud-suficiente",
  })
  const d = new RequestDispatcher(container.config, promotionRoutes(container))

  const noChannel = await d.dispatch({ method: "GET", path: "/api/promotion/channels/no-existe" })
  assert.equal(noChannel.status, 404)
  assert.equal((noChannel.payload as any).error.code, "NOT_FOUND")

  const channel = await d.dispatch({ method: "GET", path: "/api/promotion/channels/product-hunt" })
  assert.equal(channel.status, 200)
  assert.equal((channel.payload as any).id, "product-hunt")

  const noPlatform = await d.dispatch({ method: "GET", path: "/api/promotion/connectors/fake-leasing.json" })
  assert.equal(noPlatform.status, 404)

  const platform = await d.dispatch({ method: "GET", path: "/api/promotion/connectors/netlify" })
  assert.equal(platform.status, 200)
  assert.equal((platform.payload as any).id, "netlify")

  const checked = new AppError("X", 500, "x")
  assert.equal(checked.status, 500)
})

test("jsonStore: escritura atómica deja contenido, sin temporales y con modo", () => {
  const dir = mkdtempSync(join(tmpdir(), "medfex-atomic-"))
  const path = join(dir, "datos.json")
  writeFileAtomicSync(path, JSON.stringify({ ok: 1 }), { mode: 0o600 })
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { ok: 1 })
  assert.equal(statSync(path).mode & 0o777, 0o600)
  assert.deepEqual(readdirSync(dir).filter((f) => f.includes(".tmp-")), [])
  writeFileAtomicSync(path, JSON.stringify({ ok: 2 }))
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { ok: 2 })
})

test("CampaignStore: manifest corrupto -> CORRUPT_DATA con respaldo, no SyntaxError crudo", () => {
  const dir = mkdtempSync(join(tmpdir(), "medfex-corrupt-"))
  const campsDir = join(dir, "campaigns")
  mkdirSync(join(campsDir, "abcd1234-app"), { recursive: true })
  const manifest = join(campsDir, "abcd1234-app", "manifest.json")
  writeFileSync(manifest, "{corrupto")
  const store = new CampaignStore(campsDir)
  assert.throws(
    () => store.get("abcd1234"),
    (err: unknown) => {
      const e = toAppError(err)
      assert.equal(e.code, "CORRUPT_DATA")
      assert.equal(e.status, 500)
      assert.ok(!e.message.includes("position"), "no debe filtrar el detalle del parser")
      return true
    },
  )
  assert.ok(readdirSync(join(campsDir, "abcd1234-app")).some((f) => f.startsWith("manifest.json.corrupt-")), "debe quedar respaldo")
  assert.ok(existsSync(manifest), "el original corrupto se conserva")
  assert.equal(store.list().length, 0)
  assert.equal(store.find("abcd1234"), null)
})

test("DraftService: borrador corrupto -> CORRUPT_DATA al leerlo", () => {
  const dir = mkdtempSync(join(tmpdir(), "medfex-draftcorrupt-"))
  const workspaceDir = join(dir, "ws")
  mkdirSync(join(workspaceDir, "drafts"), { recursive: true })
  writeFileSync(join(workspaceDir, "drafts", "deadbeef.json"), "no-json{")
  const campaign: any = { id: "abcd1234", workspaceDir, draftIDs: [], channelIDs: [], status: "draft", slug: "app", createdAt: 1, updatedAt: 1, input: { prompt: "x" }, briefPath: "" }
  const drafts = new DraftService({ get: () => campaign, addDraft: () => campaign } as never)
  assert.throws(
    () => drafts.get("abcd1234", "deadbeef"),
    (err: unknown) => toAppError(err).code === "CORRUPT_DATA",
  )
  assert.equal(drafts.list("abcd1234").length, 0)
})

test("validación: status y channelIDs basura se rechazan con 400", async () => {
  const dir = mkdtempSync(join(tmpdir(), "medfex-valid-"))
  const campsDir = join(dir, "campaigns")
  mkdirSync(join(campsDir, "abcd1234-app"), { recursive: true })
  const manifest = join(campsDir, "abcd1234-app", "manifest.json")
  const campaign: any = { id: "abcd1234", slug: "app", status: "draft", createdAt: 1, updatedAt: 1, input: { prompt: "x" }, workspaceDir: join(campsDir, "abcd1234-app"), briefPath: "", channelIDs: [], draftIDs: [] }
  writeFileSync(manifest, JSON.stringify(campaign))
  const store = new CampaignStore(campsDir)
  assert.throws(() => store.update("abcd1234", { status: "banana" as never }), (err: unknown) => toAppError(err).status === 400 && toAppError(err).code === "BAD_REQUEST")
  assert.throws(() => store.update("abcd1234", { channelIDs: "devhunt" as never }), (err: unknown) => toAppError(err).status === 400)
  assert.throws(() => store.update("abcd1234", { channelIDs: [42] as never }), (err: unknown) => toAppError(err).status === 400)
  assert.equal(store.get("abcd1234").status, "draft")
})

test("validación: servicios del host rechazan inputs sin tipo correcto con 400 (no TypeError 500)", async () => {
  const hostStub: any = { ensure: async () => { throw new Error("el host no debe tocarse con inputs inválidos") } }
  const sessions = new SessionService(hostStub)
  await assert.rejects(() => sessions.command("ses_1", "cmd", undefined as never), (err: unknown) => toAppError(err).status === 400)
  await assert.rejects(() => sessions.switchModel("ses_1", undefined as never), (err: unknown) => toAppError(err).status === 400)
  await assert.rejects(() => sessions.switchModel("ses_1", { providerID: "openai", id: "gpt-otro" }), (err: unknown) => toAppError(err).status === 400 && /Muse Ember 1\.1 Free/.test(toAppError(err).message))
  await assert.rejects(() => sessions.shell("ses_1", ""), (err: unknown) => toAppError(err).status === 400)

  const mcp = new McpService(hostStub)
  await assert.rejects(() => mcp.add("srv", undefined as never), (err: unknown) => toAppError(err).status === 400)
  await assert.rejects(() => mcp.add("", { command: ["x"] }), (err: unknown) => toAppError(err).status === 400)

  const files = new FileService(hostStub)
  await assert.rejects(() => files.write("a.txt", undefined as never), (err: unknown) => toAppError(err).status === 400)
  await assert.rejects(() => files.write(undefined as never, "AA=="), (err: unknown) => toAppError(err).status === 400)
})

test("validación: DraftService.update rechaza status inventado y título vacío", () => {
  const dir = mkdtempSync(join(tmpdir(), "medfex-draftvalid-"))
  const workspaceDir = join(dir, "ws")
  mkdirSync(join(workspaceDir, "drafts"), { recursive: true })
  const campaign: any = { id: "abcd1234", workspaceDir, draftIDs: [], channelIDs: [], status: "draft", slug: "app", createdAt: 1, updatedAt: 1, input: { prompt: "x" }, briefPath: "" }
  const drafts = new DraftService({ get: () => campaign, addDraft: () => campaign } as never)
  const created = drafts.create("abcd1234", { channelID: "devhunt", title: "T", body: "B" })
  assert.throws(() => drafts.update("abcd1234", created.id, { status: "banana" as never }), (err: unknown) => toAppError(err).status === 400)
  assert.throws(() => drafts.update("abcd1234", created.id, { title: "   " }), (err: unknown) => toAppError(err).status === 400)
  assert.equal(drafts.get("abcd1234", created.id).status, "draft")
})

test("approveDraftForPublish: sin sesión no marca nada; si el prompt falla revierte el estado", async () => {
  const makeSvc = (sessionID: string | undefined, promptImpl: () => Promise<void>) => {
    let status = "draft"
    const svc = new PromotionService({
      config: fakeConfig,
      hosts: { hostNow: () => { throw new Error("sin host") }, ensure: async () => { throw new Error("sin host") } },
      sessions: { prompt: promptImpl },
      mcp: { list: async () => ({ data: [] }) },
      browser: { check: async () => ({ playwrightMcp: true, detail: "ok" }) },
      computerUse: { check: async () => ({ installed: false, doctorOk: false, detail: "no" }), stopRequested: () => false, ensureInstalled: async () => null },
      workspaces: {},
      campaignsStore: { get: () => ({ id: "c1", sessionID, workspaceDir: "/tmp/x", channelIDs: [] }) },
      channels: { get: () => undefined, recommend: () => [] },
      drafts: {
        get: () => ({ id: "d1", channelID: "devhunt", title: "T", status }),
        update: (_c: string, _d: string, p: any) => { status = p.status; return {} },
      },
      approvals: {},
      audit: { record: () => {} },
    } as never)
    return { svc, status: () => status }
  }

  const noSession = makeSvc(undefined, async () => {})
  await assert.rejects(() => noSession.svc.approveDraftForPublish("c1", "d1"))
  assert.equal(noSession.status(), "draft", "sin sesión el borrador no debe quedar aprobado")

  const failingPrompt = makeSvc("ses_1", async () => { throw new Error("host caído") })
  await assert.rejects(() => failingPrompt.svc.approveDraftForPublish("c1", "d1"))
  assert.equal(failingPrompt.status(), "draft", "si el prompt falla el borrador vuelve a su estado anterior")

  const okPrompt = makeSvc("ses_1", async () => {})
  await okPrompt.svc.approveDraftForPublish("c1", "d1")
  assert.equal(okPrompt.status(), "approved")
})

test("toolchain: MCP caído devuelve mcpError explícito, no una lista vacía aparentemente sana", async () => {
  const svc = new PromotionService({
    config: fakeConfig,
    hosts: {},
    sessions: {},
    mcp: { list: async () => { throw new Error("connection refused 127.0.0.1:9999") } },
    browser: { check: async () => ({ playwrightMcp: true, detail: "ok" }) },
    computerUse: { check: async () => ({ installed: false, doctorOk: false, detail: "no" }) },
    workspaces: {},
    campaignsStore: { find: () => null },
    channels: {},
    drafts: {},
    approvals: {},
    audit: {},
  } as never)
  const report = await svc.toolchain()
  assert.deepEqual(report.mcpServers, [])
  assert.ok(report.mcpError?.includes("connection refused"))
})

test("CampaignBudgetService.usage: sesión caída -> error explícito, no ceros mudos", async () => {
  const dir = mkdtempSync(join(tmpdir(), "medfex-budget-"))
  const budgets = new CampaignBudgetService(dir, { get: () => ({ sessionID: "ses_x" }) } as never, { get: async () => { throw new Error("sesión expirada") } } as never)
  const usage = await budgets.usage("c1")
  assert.equal(usage.spentUsd, 0)
  assert.ok(usage.error?.includes("sesión expirada"))
  assert.equal(usage.overBudget, false)
})

test("AuditService.record: si no puede escribir el fichero no tumba la operación", () => {
  const dir = mkdtempSync(join(tmpdir(), "medfex-audit-"))
  const audit = new AuditService(dir)
  mkdirSync(join(dir, "audit.jsonl"))
  const entry = audit.record({ action: "test.action", detail: { x: 1 } })
  assert.equal(entry.action, "test.action")
})

test("ScheduleService.tick: una notificación que explota no impide ejecutar ni persistir la tarea", async () => {
  const dir = mkdtempSync(join(tmpdir(), "medfex-sched-"))
  const notifications = new NotificationService(dir)
  let notifyCalls = 0
  ;(notifications as any).notify = () => { notifyCalls++; throw new Error("disco lleno al notificar") }
  const schedules = new ScheduleService({
    dataDir: dir,
    campaigns: { get: () => ({ id: "c1", sessionID: "ses_1", workspaceDir: dir }) } as never,
    sessions: { prompt: async () => {} } as never,
    notifications,
    audit: new AuditService(dir),
  })
  schedules.create("c1", { kind: "custom", runAt: Date.now() - 1000, text: "hola" })
  const executed = await schedules.tick()
  assert.equal(executed.length, 1)
  assert.equal(executed[0]!.status, "done")
  assert.ok(notifyCalls >= 1)
  assert.equal(schedules.list()[0]!.status, "done")
})

test("LandingService.deploy: si el prompt al agente falla, la landing queda en failed (no deploy_requested)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "medfex-landing-"))
  const workspaceDir = join(dir, "ws")
  mkdirSync(workspaceDir, { recursive: true })
  const campaign: any = { id: "c1", slug: "app", status: "draft", createdAt: 1, updatedAt: 1, input: { prompt: "mi app", websiteMode: "create" }, workspaceDir, briefPath: "", channelIDs: [], draftIDs: [], sessionID: "ses_1" }
  const landing = new LandingService({
    campaigns: { get: () => campaign } as never,
    sessions: { prompt: async () => { throw new Error("sesión no responde") } } as never,
    mcp: { list: async () => ({ data: [] }) } as never,
    connectors: new ConnectorService(),
  })
  await assert.rejects(() => landing.deploy("c1", "netlify"))
  const stored = JSON.parse(readFileSync(join(workspaceDir, "landing", "landing.json"), "utf8"))
  assert.equal(stored.status, "failed")
})

async function freePort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const port = (server.address() as AddressInfo).port
  await new Promise<void>((resolve) => server.close(() => resolve()))
  return port
}

test("límites: el máximo admite un adjunto de 50 MB en base64 por HTTP e IPC", () => {
  const base64Of50mb = Math.ceil((50 * 1024 * 1024 * 4) / 3)
  assert.ok(MAX_BODY_BYTES > base64Of50mb, "el body HTTP debe admitir un vídeo de 50 MB")
  assert.ok(MAX_IPC_FRAME_CHARS > base64Of50mb, "el frame IPC debe admitir un vídeo de 50 MB")
})

test("ApiServer: payload dentro del límite pasa (40 MB) y el excesivo responde 413 PAYLOAD_TOO_LARGE", async () => {
  const port = await freePort()
  const eventsStub: any = { on: () => () => {} }
  const routes = [{ method: "POST", pattern: "/api/promotion/campaigns", handler: ({ body }: any) => ({ recursos: body.resources?.length ?? 0 }) }]
  const api = new ApiServer({ ...fakeConfig, transport: "http", port, token: "tok" }, routes as never, eventsStub)
  await api.start()
  try {
    const big = JSON.stringify({ prompt: "x", resources: [{ kind: "video", base64: "A".repeat(40 * 1024 * 1024) }] })
    const ok = await fetch(`http://127.0.0.1:${port}/api/promotion/campaigns`, { method: "POST", headers: { authorization: "Bearer tok", "content-type": "application/json" }, body: big })
    assert.equal(ok.status, 200)
    assert.deepEqual(await ok.json(), { recursos: 1 })
  } finally {
    await api.stop()
  }

  const port2 = await freePort()
  const limited = new ApiServer({ ...fakeConfig, transport: "http", port: port2, token: "tok" }, routes as never, eventsStub, { maxBodyBytes: 4096 })
  await limited.start()
  try {
    const res = await fetch(`http://127.0.0.1:${port2}/api/promotion/campaigns`, { method: "POST", headers: { authorization: "Bearer tok", "content-type": "application/json" }, body: JSON.stringify({ prompt: "x".repeat(8192) }) })
    assert.equal(res.status, 413)
    const json = await res.json() as any
    assert.equal(json.error.code, "PAYLOAD_TOO_LARGE")
    assert.ok(json.error.message.includes("demasiado grande"))
  } finally {
    await limited.stop()
  }
})

test("ApiServer MVP sin token: auth none deja pasar sin cabecera y el modo token sigue exigiendo Bearer", async () => {
  const eventsStub: any = { on: () => () => {} }
  const routes = [{ method: "GET", pattern: "/api/promotion/campaigns", handler: () => [] }]
  const portNone = await freePort()
  const open = new ApiServer({ ...fakeConfig, transport: "http", port: portNone, token: "", auth: "none" }, routes as never, eventsStub)
  await open.start()
  try {
    const res = await fetch(`http://127.0.0.1:${portNone}/api/promotion/campaigns`)
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), [])
  } finally {
    await open.stop()
  }

  const portToken = await freePort()
  const closed = new ApiServer({ ...fakeConfig, transport: "http", port: portToken, token: "tok" }, routes as never, eventsStub)
  await closed.start()
  try {
    const denied = await fetch(`http://127.0.0.1:${portToken}/api/promotion/campaigns`)
    assert.equal(denied.status, 401)
    const allowed = await fetch(`http://127.0.0.1:${portToken}/api/promotion/campaigns`, { headers: { authorization: "Bearer tok" } })
    assert.equal(allowed.status, 200)
  } finally {
    await closed.stop()
  }
})

test("ApiServer: GET / y HEAD / responden 200 sin auth (health check de Render)", async () => {
  const port = await freePort()
  const eventsStub: any = { on: () => () => {} }
  const api = new ApiServer({ ...fakeConfig, transport: "http", port, token: "tok" }, [] as never, eventsStub)
  await api.start()
  try {
    const root = await fetch(`http://127.0.0.1:${port}/`)
    assert.equal(root.status, 200)
    assert.equal(((await root.json()) as any).ok, true)
    const head = await fetch(`http://127.0.0.1:${port}/`, { method: "HEAD" })
    assert.equal(head.status, 200)
    const health = await fetch(`http://127.0.0.1:${port}/health`, { method: "HEAD" })
    assert.equal(health.status, 200)
    const sinCors = await fetch(`http://127.0.0.1:${port}/`, { headers: { origin: "https://sitio.example" } })
    assert.equal(sinCors.headers.get("access-control-allow-origin"), null)
    const vercel = await fetch(`http://127.0.0.1:${port}/`, { headers: { origin: "https://medfex.vercel.app" } })
    assert.equal(vercel.headers.get("access-control-allow-origin"), "https://medfex.vercel.app")
  } finally {
    await api.stop()
  }

  const port2 = await freePort()
  const open = new ApiServer({ ...fakeConfig, transport: "http", port: port2, token: "", auth: "none" }, [] as never, eventsStub)
  await open.start()
  try {
    const conCors = await fetch(`http://127.0.0.1:${port2}/`, { headers: { origin: "https://cualquier-sitio.example" } })
    assert.equal(conCors.status, 200)
    assert.equal(conCors.headers.get("access-control-allow-origin"), "https://cualquier-sitio.example")
  } finally {
    await open.stop()
  }
})

test("IpcServer: frame sobre el límite responde 413 con código claro y el servidor sigue vivo", async () => {
  const input = new PassThrough()
  const output = new PassThrough()
  const frames: any[] = []
  let buffer = ""
  output.on("data", (chunk: Buffer) => {
    buffer += chunk.toString()
    const lines = buffer.split("\n")
    buffer = lines.pop() ?? ""
    for (const line of lines) if (line.trim()) frames.push(JSON.parse(line))
  })
  const eventsStub: any = { on: () => () => {} }
  const ipc = new IpcServer(new RequestDispatcher(fakeConfig, [{ method: "POST", pattern: "/api/promotion/campaigns", handler: () => ({ ok: true }) }]), eventsStub, () => {}, input, output, { maxFrameChars: 512 })
  await ipc.start()
  input.write(`${JSON.stringify({ id: 9, method: "POST", path: "/api/promotion/campaigns", body: { prompt: "x".repeat(4096) } })}\n`)
  input.write(`${JSON.stringify({ id: 10, method: "POST", path: "/api/promotion/campaigns", body: { prompt: "ok" } })}\n`)
  await new Promise((r) => setTimeout(r, 120))
  const big = frames.find((f) => f.id === 9)
  assert.equal(big.status, 413)
  assert.equal(big.payload.error.code, "PAYLOAD_TOO_LARGE")
  const small = frames.find((f) => f.id === 10)
  assert.equal(small.status, 200)
  input.end()
})
