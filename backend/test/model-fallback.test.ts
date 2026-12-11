import { test } from "node:test"
import assert from "node:assert/strict"
import { classifyModelError, ModelFallbackService, modelKey, multimodalScore, parseModelFallbackChain, rankFallbackModels } from "../src/services/opencode/ModelFallbackService.js"

function modelFixture(overrides: Record<string, unknown>) {
  return {
    id: "fallback/model",
    modelID: "model",
    providerID: "fallback",
    type: "chat",
    status: "active",
    enabled: true,
    capabilities: { tools: true, input: ["text"], output: ["text"] },
    limit: { context: 128000, output: 4096 },
    cost: [{ input: 1, output: 2, cache: { read: 0, write: 0 } }],
    ...overrides,
  }
}

test("fallback: el ranking prioriza el poder multimodal (video > imagen+audio > texto) y excluye no aptos", () => {
  const textOnly = modelFixture({ id: "p/text-only", modelID: "text-only", providerID: "p" })
  const imageModel = modelFixture({ id: "p/image", modelID: "image", providerID: "p", capabilities: { tools: true, input: ["text", "image"], output: ["text"] } })
  const videoModel = modelFixture({ id: "p/video", modelID: "video", providerID: "p", capabilities: { tools: true, input: ["text", "image", "video", "audio"], output: ["text"] }, limit: { context: 64000, output: 4096 } })
  const embedding = modelFixture({ id: "p/embed", modelID: "embed", providerID: "p", type: "embedding", capabilities: { tools: false, input: ["text"], output: [] } })
  const imageGen = modelFixture({ id: "p/gen", modelID: "gen", providerID: "p", type: "image", capabilities: { tools: false, input: ["text"], output: ["image"] } })
  const noTools = modelFixture({ id: "p/notools", modelID: "notools", providerID: "p", capabilities: { tools: false, input: ["text", "image", "video"], output: ["text"] } })
  const deprecated = modelFixture({ id: "p/old", modelID: "old", providerID: "p", status: "deprecated", capabilities: { tools: true, input: ["text", "video"], output: ["text"] } })
  const disabled = modelFixture({ id: "p/off", modelID: "off", providerID: "p", enabled: false, capabilities: { tools: true, input: ["text", "video"], output: ["text"] } })

  assert.ok(multimodalScore(videoModel) > multimodalScore(imageModel))
  assert.ok(multimodalScore(imageModel) > multimodalScore(textOnly))

  const ranked = rankFallbackModels([textOnly, embedding, imageModel, noTools, videoModel, imageGen, deprecated, disabled])
  assert.deepEqual(ranked.map((c) => c.id), ["video", "image", "text-only"])
  assert.deepEqual(rankFallbackModels([textOnly, imageModel], [{ providerID: "p", id: "image" }]).map((c) => c.id), ["text-only"])
})

test("fallback: a igual multimodal manda el contexto mayor y luego el modelo más barato", () => {
  const small = modelFixture({ id: "p/small", modelID: "small", providerID: "p", limit: { context: 32000, output: 1000 }, cost: [{ input: 0.1, output: 0.1, cache: { read: 0, write: 0 } }] })
  const bigExpensive = modelFixture({ id: "p/big", modelID: "big", providerID: "p", limit: { context: 256000, output: 1000 }, cost: [{ input: 9, output: 9, cache: { read: 0, write: 0 } }] })
  const ranked = rankFallbackModels([small, bigExpensive])
  assert.deepEqual(ranked.map((c) => c.id), ["big", "small"])
})

test("fallback: clasificación de errores recuperables frente a no recuperables", () => {
  assert.equal(classifyModelError({ type: "provider.free-limit", message: "Free usage limit reached", status: 429 }).recoverable, true)
  assert.equal(classifyModelError({ type: "provider.overloaded", message: "overloaded", status: 503 }).recoverable, true)
  assert.equal(classifyModelError({ message: "model xyz not found", status: 404 }).recoverable, true)
  assert.equal(classifyModelError({ type: "provider.auth", message: "invalid api key", status: 401 }).recoverable, true)
  assert.equal(classifyModelError({ message: "This model does not support image input", status: 400 }).recoverable, true)
  assert.equal(classifyModelError({ type: "content-filter", message: "blocked by content filter" }).recoverable, false)
  assert.equal(classifyModelError({ message: "prompt is invalid: missing field", status: 400 }).recoverable, false)
  assert.equal(classifyModelError(undefined).recoverable, false)
})

test("fallback: parsea la cadena explícita provider/model sin duplicados", () => {
  assert.deepEqual(parseModelFallbackChain("openai/gpt-x, anthropic/claude-y, openai/gpt-x, sinformato, , opencode/big-pickle"), [
    { providerID: "openai", id: "gpt-x" },
    { providerID: "anthropic", id: "claude-y" },
    { providerID: "opencode", id: "big-pickle" },
  ])
  assert.deepEqual(parseModelFallbackChain(""), [])
  assert.deepEqual(parseModelFallbackChain(undefined), [])
})

function fakeFallback(catalog: unknown[], options: { current?: { providerID: string; id: string }; failSwitchFor?: string[]; maxAttempts?: number } = {}) {
  const switched: Array<{ providerID: string; id: string }> = []
  const prompted: Array<{ sessionID: string; text: string; metadata?: Record<string, unknown> }> = []
  const sessions = {
    get: async () => ({ model: options.current ?? { providerID: "p", id: "primary" } }),
    switchModel: async (_sessionID: string, model: { providerID: string; id: string }) => {
      if ((options.failSwitchFor ?? []).includes(modelKey(model))) throw new Error("modelo no disponible en este location")
      switched.push(model)
    },
    prompt: async (sessionID: string, input: { text: string; metadata?: Record<string, unknown> }) => {
      prompted.push({ sessionID, text: input.text, metadata: input.metadata })
    },
  }
  const hosts = {
    ensure: async () => ({
      model: {
        list: async (...args: unknown[]) => {
          if (args.length === 0) return { data: catalog }
          const arg = args[0] as { types?: string[] } | undefined
          return { data: arg?.types?.includes("chat") ? catalog : [] }
        },
      },
    }),
  }
  const service = new ModelFallbackService({
    hosts: hosts as never,
    sessions: sessions as never,
    maxAttempts: options.maxAttempts,
  })
  return { service, switched, prompted }
}

const quotaError = { type: "provider.free-limit", message: "Free usage limit reached", status: 429 }

test("fallback: al fallar cambia al más multimodal disponible, excluye el actual y relanza el turno por dentro", async () => {
  const catalog = [
    modelFixture({ id: "p/plain", modelID: "plain", providerID: "p" }),
    modelFixture({ id: "q/vision", modelID: "vision", providerID: "q", capabilities: { tools: true, input: ["text", "image"], output: ["text"] } }),
    modelFixture({ id: "q/omni", modelID: "omni", providerID: "q", capabilities: { tools: true, input: ["text", "image", "video", "audio", "pdf"], output: ["text"] } }),
    modelFixture({ id: "p/primary", modelID: "primary", providerID: "p", capabilities: { tools: true, input: ["text", "video"], output: ["text"] } }),
  ]
  const { service, switched, prompted } = fakeFallback(catalog)
  service.notePrompt("ses_1", "promociona mi app")

  const first = await service.handleExecutionFailed("ses_1", quotaError)
  assert.equal(first.switched, true)
  assert.deepEqual(switched, [{ providerID: "q", id: "omni" }])
  assert.equal(prompted.length, 1)
  assert.equal(prompted[0]!.metadata?.medfexInternal, true)
  assert.match(prompted[0]!.text, /cambió a otro modelo|ya cambió a otro modelo/)

  const second = await service.handleExecutionFailed("ses_1", quotaError)
  assert.equal(second.switched, true)
  assert.deepEqual(switched[1], { providerID: "q", id: "vision" })
  assert.ok(service.triedModels("ses_1").includes("q/omni"))
  assert.ok(service.triedModels("ses_1").includes("p/primary"))
})

test("fallback: si el primer cambio es rechazado sigue con el siguiente; se agota sin bucle y respeta el tope de intentos", async () => {
  const catalog = [
    modelFixture({ id: "q/omni", modelID: "omni", providerID: "q", capabilities: { tools: true, input: ["text", "image", "video"], output: ["text"] } }),
    modelFixture({ id: "q/vision", modelID: "vision", providerID: "q", capabilities: { tools: true, input: ["text", "image"], output: ["text"] } }),
    modelFixture({ id: "q/plain", modelID: "plain", providerID: "q" }),
  ]
  const { service, switched } = fakeFallback(catalog, { failSwitchFor: ["q/omni"], maxAttempts: 3 })
  const first = await service.handleExecutionFailed("ses_2", quotaError)
  assert.equal(first.switched, true)
  assert.deepEqual(switched, [{ providerID: "q", id: "vision" }])

  const second = await service.handleExecutionFailed("ses_2", quotaError)
  assert.equal(second.switched, true)
  assert.deepEqual(switched[1], { providerID: "q", id: "plain" })

  const third = await service.handleExecutionFailed("ses_2", quotaError)
  assert.equal(third.switched, false)
  assert.equal(third.exhausted, true)
  assert.equal(switched.length, 2)
})

test("fallback: un error no recuperable no cambia de modelo ni relanza nada", async () => {
  const { service, switched, prompted } = fakeFallback([modelFixture({})])
  const result = await service.handleExecutionFailed("ses_3", { type: "content-filter", message: "blocked" })
  assert.equal(result.switched, false)
  assert.equal(switched.length, 0)
  assert.equal(prompted.length, 0)
})

test("fallback: sin catálogo ni cadena explícita no inventa modelos y se agota limpio", async () => {
  const { service, switched } = fakeFallback([])
  const result = await service.handleExecutionFailed("ses_4", quotaError)
  assert.equal(result.switched, false)
  assert.equal(result.exhausted, true)
  assert.equal(switched.length, 0)
})
