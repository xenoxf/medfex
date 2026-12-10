import { test } from "node:test"
import assert from "node:assert/strict"
import { PassThrough } from "node:stream"
import { IpcServer } from "../src/transport/IpcServer.js"
import { RequestDispatcher, type Route } from "../src/transport/RequestDispatcher.js"
import { badRequest } from "../src/services/errors.js"
import type { BackendConfig } from "../src/types/config.js"

function fakeConfig(): BackendConfig {
  return {
    transport: "ipc",
    port: 0,
    host: "127.0.0.1",
    token: "unused-in-ipc",
    dataDir: "/tmp",
    databasePath: "/tmp/x.db",
    campaignsDir: "/tmp/campaigns",
    logLevel: "warn",
    autoPermission: true,
    requireApprovalBeforePublish: false,
  }
}

async function tick(ms = 30): Promise<void> {
  await new Promise((r) => setTimeout(r, ms))
}

test("ipc: ready + request/response por id + eventos + errores de ruta", async () => {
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

  let emitEvent: ((e: any) => void) | null = null
  const eventsStub = {
    on: (listener: (e: any) => void) => {
      emitEvent = listener
      return () => { emitEvent = null }
    },
  }

  const routes: Route[] = [
    { method: "GET", pattern: "/api/ping/:name", handler: ({ params }) => ({ pong: params.name }) },
    { method: "POST", pattern: "/api/echo", handler: ({ body }) => body },
    { method: "GET", pattern: "/api/fail", handler: () => { throw badRequest("petición mala") } },
  ]

  let shutdowns = 0
  const server = new IpcServer(new RequestDispatcher(fakeConfig(), routes), eventsStub as never, () => { shutdowns++ }, input, output)
  await server.start()
  await tick()
  assert.deepEqual(frames[0].ready.transport, "ipc")

  input.write(`${JSON.stringify({ id: 1, method: "GET", path: "/api/ping/medfex" })}\n`)
  input.write(`${JSON.stringify({ id: 2, method: "POST", path: "/api/echo", body: { hola: 1 } })}\n`)
  input.write(`${JSON.stringify({ id: 3, method: "GET", path: "/api/fail" })}\n`)
  input.write(`${JSON.stringify({ id: 4, method: "GET", path: "/api/nope" })}\n`)
  input.write("esto no es json\n")
  await tick()

  const byId = new Map(frames.filter((f) => typeof f.id === "number").map((f) => [f.id, f]))
  assert.deepEqual(byId.get(1), { id: 1, status: 200, payload: { pong: "medfex" } })
  assert.deepEqual(byId.get(2), { id: 2, status: 200, payload: { hola: 1 } })
  assert.equal(byId.get(3).status, 400)
  assert.equal(byId.get(3).payload.error.code, "BAD_REQUEST")
  assert.equal(byId.get(4).status, 404)

  // Eventos del host: frame sin id, directo a Rust -> webview.
  emitEvent!({ type: "session.updated", receivedAt: 123, event: { type: "session.updated" } })
  await tick()
  const eventFrame = frames.find((f) => f.event?.type === "session.updated")
  assert.ok(eventFrame, "debió salir un frame {event}")

  // EOF en stdin (Rust cierra la tubería) -> apagado.
  input.end()
  await tick()
  assert.equal(shutdowns, 1)
})
