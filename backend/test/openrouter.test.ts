import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { ConfigService, DEFAULT_MODEL } from "../src/services/config/ConfigService.js"
import { connectOpenRouter, OPENROUTER_LABEL } from "../src/services/opencode/OpenRouterConnect.js"
import { ProviderService } from "../src/services/opencode/CatalogServices.js"
import { createContainer } from "../src/container.js"
import { WorkspaceService } from "../src/services/promotion/WorkspaceService.js"

test("config: Muse Ember 1.1 Free es el modelo por defecto y la clave de OpenRouter se lee del fichero local sin env", () => {
  const dataDir = mkdtempSync(join(tmpdir(), "medfex-openrouter-"))
  writeFileSync(join(dataDir, "openrouter.key"), "  sk-test-desde-fichero\n", { mode: 0o600 })
  const saved = {
    model: process.env.MEDFEX_DEFAULT_MODEL,
    orKey: process.env.OPENROUTER_API_KEY,
    medfexOrKey: process.env.MEDFEX_OPENROUTER_API_KEY,
  }
  delete process.env.MEDFEX_DEFAULT_MODEL
  delete process.env.OPENROUTER_API_KEY
  delete process.env.MEDFEX_OPENROUTER_API_KEY
  try {
    const config = new ConfigService({ dataDir, campaignsDir: join(dataDir, "campaigns"), databasePath: join(dataDir, "t.db"), token: "token-de-test-con-longitud-suficiente" }).config
    assert.equal(config.defaultModel, DEFAULT_MODEL)
    assert.equal(config.defaultModel, "openrouter/meta/muse-ember-1.1:free")
    assert.equal(config.openRouterApiKey, "sk-test-desde-fichero")
  } finally {
    if (saved.model !== undefined) process.env.MEDFEX_DEFAULT_MODEL = saved.model
    if (saved.orKey !== undefined) process.env.OPENROUTER_API_KEY = saved.orKey
    if (saved.medfexOrKey !== undefined) process.env.MEDFEX_OPENROUTER_API_KEY = saved.medfexOrKey
  }
})

test("config: Muse Ember 1.1 Free va fijado siempre; ni env ni override lo cambian", () => {
  const dataDir = mkdtempSync(join(tmpdir(), "medfex-model-fijo-"))
  const savedModel = process.env.MEDFEX_DEFAULT_MODEL
  const savedFallbacks = process.env.MEDFEX_MODEL_FALLBACKS
  process.env.MEDFEX_DEFAULT_MODEL = "anthropic/claude-otro"
  process.env.MEDFEX_MODEL_FALLBACKS = "openai/gpt-otro"
  try {
    const config = new ConfigService({ dataDir, campaignsDir: join(dataDir, "campaigns"), databasePath: join(dataDir, "t.db"), token: "token-de-test-con-longitud-suficiente", defaultModel: "openai/gpt-otro", modelFallbacks: ["openai/gpt-otro"] }).config
    assert.equal(config.defaultModel, "openrouter/meta/muse-ember-1.1:free")
    assert.deepEqual(config.modelFallbacks, ["opencode/muse-ember-1.1-free", "openrouter/meta/muse-ember-1.1:free", "opencode/subq-savant-1.4-free"])
  } finally {
    if (savedModel === undefined) delete process.env.MEDFEX_DEFAULT_MODEL
    else process.env.MEDFEX_DEFAULT_MODEL = savedModel
    if (savedFallbacks === undefined) delete process.env.MEDFEX_MODEL_FALLBACKS
    else process.env.MEDFEX_MODEL_FALLBACKS = savedFallbacks
  }
})

test("config: la variable de entorno de OpenRouter manda sobre el fichero local", () => {
  const dataDir = mkdtempSync(join(tmpdir(), "medfex-openrouter-env-"))
  writeFileSync(join(dataDir, "openrouter.key"), "sk-del-fichero", { mode: 0o600 })
  const saved = process.env.OPENROUTER_API_KEY
  process.env.OPENROUTER_API_KEY = "sk-del-entorno"
  try {
    const config = new ConfigService({ dataDir, campaignsDir: join(dataDir, "campaigns"), databasePath: join(dataDir, "t.db"), token: "token-de-test-con-longitud-suficiente" }).config
    assert.equal(config.openRouterApiKey, "sk-del-entorno")
  } finally {
    if (saved === undefined) delete process.env.OPENROUTER_API_KEY
    else process.env.OPENROUTER_API_KEY = saved
  }
})

function fakeHost(options: { existing?: Array<Record<string, unknown>>; connectKeyFails?: boolean } = {}) {
  const calls = { connectKey: [] as any[], create: [] as any[], remove: [] as any[], activate: [] as any[] }
  const host = {
    credential: {
      list: async () => options.existing ?? [],
      create: async (input: any) => { calls.create.push(input); return { id: "cred-new" } },
      activate: async (input: any) => { calls.activate.push(input) },
      remove: async (input: any) => { calls.remove.push(input) },
    },
    integration: {
      connect: {
        key: async (input: any) => {
          calls.connectKey.push(input)
          if (options.connectKeyFails) throw new Error("integration no encontrada en este host")
        },
      },
    },
  }
  return { host: host as never, calls }
}

test("openrouter: sin clave no toca el SDK; con la misma clave ya conectada no repite", async () => {
  const absent = fakeHost()
  assert.equal(await connectOpenRouter(absent.host, undefined), "absent")
  assert.equal(absent.calls.connectKey.length, 0)
  assert.equal(absent.calls.create.length, 0)

  const already = fakeHost({ existing: [{ id: "c1", integrationID: "openrouter", label: OPENROUTER_LABEL, value: { type: "key", key: "sk-1" } }] })
  assert.equal(await connectOpenRouter(already.host, "sk-1"), "already")
  assert.equal(already.calls.connectKey.length, 0)
  assert.equal(already.calls.create.length, 0)
})

test("openrouter: conecta vía integration y, si esa vía no está, vía credential activada", async () => {
  const viaIntegration = fakeHost()
  assert.equal(await connectOpenRouter(viaIntegration.host, "sk-2"), "connected-via-integration")
  assert.equal(viaIntegration.calls.connectKey[0].integrationID, "openrouter")
  assert.equal(viaIntegration.calls.connectKey[0].label, OPENROUTER_LABEL)

  const viaCredential = fakeHost({ connectKeyFails: true })
  assert.equal(await connectOpenRouter(viaCredential.host, "sk-3"), "connected-via-credential")
  assert.equal(viaCredential.calls.create[0].integrationID, "openrouter")
  assert.equal(viaCredential.calls.create[0].activate, true)
  assert.equal(viaCredential.calls.create[0].value.type, "key")
})

test("migración: al arrancar, las sesiones de campaña pasan al modelo principal configurado", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "medfex-migrate-"))
  const container = createContainer({ dataDir, campaignsDir: join(dataDir, "campaigns"), databasePath: join(dataDir, "t.db"), token: "token-de-test-con-longitud-suficiente" })
  const ws = new WorkspaceService(join(dataDir, "campaigns"))
  const campaign = container.campaignsStore.save(ws.createWorkspace({ prompt: "promociona mi app" }))
  container.campaignsStore.update(campaign.id, { sessionID: "ses_mig" })
  const switched: Array<{ providerID: string; id: string }> = []
  const sessions = container.sessions as any
  sessions.get = async () => ({ model: { providerID: "opencode", id: "muse-ember-1.1-free" } })
  sessions.switchModel = async (_sessionID: string, model: { providerID: string; id: string }) => { switched.push(model) }
  sessions.messages = async () => ({ busy: true, data: [] })
  await container.reconcileCampaignStatuses()
  assert.deepEqual(switched, [{ providerID: "openrouter", id: "meta/muse-ember-1.1:free" }])
  sessions.get = async () => ({ model: { providerID: "openrouter", id: "meta/muse-ember-1.1:free" } })
  await container.migrateCampaignSessionsToDefaultModel()
  assert.equal(switched.length, 1)
})

test("providers: las respuestas nunca devuelven la apiKey en claro", async () => {
  const hosts = {
    ensure: async () => ({
      provider: {
        list: async () => ({ data: [{ id: "openrouter", settings: { apiKey: "sk-secreta", baseURL: "https://openrouter.ai/api/v1" } }] }),
        get: async () => ({ data: { id: "openrouter", settings: { apiKey: "sk-secreta" } } }),
      },
    }),
  }
  const service = new ProviderService(hosts as never)
  const listed = (await service.list()) as any
  const got = (await service.get("openrouter")) as any
  assert.equal(listed.data[0].settings.apiKey, "[redacted]")
  assert.equal(listed.data[0].settings.baseURL, "https://openrouter.ai/api/v1")
  assert.equal(got.data.settings.apiKey, "[redacted]")
  assert.ok(!JSON.stringify(listed).includes("sk-secreta"))
  assert.ok(!JSON.stringify(got).includes("sk-secreta"))
})

test("openrouter: si la clave del fichero rota, sustituye la credencial anterior propia", async () => {
  const rotated = fakeHost({ existing: [{ id: "cred-old", integrationID: "openrouter", label: OPENROUTER_LABEL, value: { type: "key", key: "sk-vieja" } }] })
  assert.equal(await connectOpenRouter(rotated.host, "sk-nueva"), "connected-via-integration")
  assert.deepEqual(rotated.calls.remove, [{ credentialID: "cred-old" }])
})
