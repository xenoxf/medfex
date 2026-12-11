import { test } from "node:test"
import assert from "node:assert/strict"
import { flattenedModelKeys, formatContextSize, formatModelRef, freeFirst, freeModelOptions, groupModelOptions, isAllowedModelOption, modelDisplayName, modelOptionFromRaw, modelOptionsFromRaw, providerInitials, providerNamesFromRaw } from "./modelList"

function rawModel(overrides: Record<string, unknown>) {
  return {
    id: "opencode/big-pickle",
    modelID: "big-pickle",
    providerID: "opencode",
    name: "Big Pickle",
    type: "chat",
    status: "active",
    enabled: true,
    capabilities: { tools: true, input: ["text"], output: ["text"] },
    cost: [{ input: 0, output: 0, cache: { read: 0, write: 0 } }],
    limit: { context: 128000, output: 4096 },
    ...overrides,
  }
}

test("selector: normaliza modelos del SDK y descarta los que no sirven para chatear", () => {
  const options = modelOptionsFromRaw({
    data: [
      rawModel({}),
      rawModel({ id: "openai/gpt-x", modelID: "gpt-x", providerID: "openai", name: "GPT X", cost: [{ input: 2, output: 4, cache: { read: 0, write: 0 } }] }),
      rawModel({ id: "openrouter/openai/gpt-y:free", modelID: "openai/gpt-y:free", providerID: "openrouter", name: "GPT Y Free" }),
      rawModel({ id: "p/embed", modelID: "embed", providerID: "p", type: "embedding" }),
      rawModel({ id: "p/image", modelID: "image", providerID: "p", type: "image" }),
      rawModel({ id: "p/off", modelID: "off", providerID: "p", enabled: false }),
      rawModel({ id: "p/old", modelID: "old", providerID: "p", status: "deprecated" }),
      rawModel({ id: "p/notools", modelID: "notools", providerID: "p", capabilities: { tools: false, input: ["text"], output: ["text"] } }),
      rawModel({}),
    ],
  })
  assert.deepEqual(options.map((option) => option.key).sort(), ["openai/gpt-x", "opencode/big-pickle", "openrouter/openai/gpt-y:free"])
  const byKey = new Map(options.map((option) => [option.key, option]))
  assert.equal(byKey.get("opencode/big-pickle")?.free, true)
  assert.equal(byKey.get("openai/gpt-x")?.free, false)
  assert.equal(byKey.get("openrouter/openai/gpt-y:free")?.free, true)
  assert.equal(byKey.get("openrouter/openai/gpt-y:free")?.id, "openai/gpt-y:free")
  assert.equal(byKey.get("opencode/big-pickle")?.contextLimit, 128000)
})

test("selector: la tarjeta sale de las capacidades reales (modalidades, herramientas y razonamiento)", () => {
  const options = modelOptionsFromRaw({
    data: [
      rawModel({
        id: "openai/gpt-x",
        modelID: "gpt-x",
        providerID: "openai",
        name: "GPT X",
        capabilities: { tools: true, input: ["text", "image", "video", "pdf", "audio"], output: ["text"] },
        limit: { context: 1048576, output: 65536 },
        variants: [{ id: "low", settings: { reasoning: { effort: "low" } } }],
      }),
      rawModel({
        id: "openai/gpt-y",
        modelID: "gpt-y",
        providerID: "openai",
        name: "GPT Y",
        capabilities: { tools: true, input: ["text"], output: ["text"] },
        variants: [{ id: "none", settings: { reasoning: { effort: "none" } } }],
      }),
      rawModel({ id: "openai/gpt-z", modelID: "gpt-z", providerID: "openai", name: "GPT Z" }),
    ],
  })
  const byKey = new Map(options.map((option) => [option.key, option]))
  const gptX = byKey.get("openai/gpt-x")
  assert.deepEqual(gptX?.inputModalities, ["text", "image", "video", "pdf", "audio"])
  assert.deepEqual(gptX?.outputModalities, ["text"])
  assert.equal(gptX?.supportsTools, true)
  assert.equal(gptX?.reasoning, true)
  assert.equal(gptX?.outputLimit, 65536)
  assert.equal(byKey.get("openai/gpt-y")?.supportsTools, true)
  assert.equal(byKey.get("openai/gpt-y")?.reasoning, false)
  assert.equal(byKey.get("openai/gpt-z")?.reasoning, undefined)
})

test("selector: deriva provider e id cuando solo viene el id compuesto y usa nombres de proveedor conocidos", () => {
  const names = providerNamesFromRaw({ data: [{ id: "openai", name: "OpenAI real" }] })
  const options = modelOptionsFromRaw({ data: [{ id: "openai/gpt-x", name: "GPT X", capabilities: { tools: true, input: ["text"], output: ["text"] } }] }, names)
  assert.equal(options.length, 1)
  assert.equal(options[0]?.providerID, "openai")
  assert.equal(options[0]?.providerName, "OpenAI real")
  assert.equal(options[0]?.id, "gpt-x")
})

test("selector: los gratis van primero en cada proveedor y en su propia sección", () => {
  const options = modelOptionsFromRaw({
    data: [
      rawModel({ id: "openai/aaa-paid", modelID: "aaa-paid", providerID: "openai", name: "AAA Paid", cost: [{ input: 3, output: 3, cache: { read: 0, write: 0 } }] }),
      rawModel({ id: "openai/zzz-free", modelID: "zzz-free", providerID: "openai", name: "ZZZ Free", cost: [{ input: 0, output: 0, cache: { read: 0, write: 0 } }] }),
      rawModel({ id: "zprovider/mid", modelID: "mid", providerID: "zprovider", name: "Mid", cost: [{ input: 1, output: 1, cache: { read: 0, write: 0 } }] }),
    ],
  })
  const openai = groupModelOptions(options, "", undefined).find((group) => group.providerID === "openai")
  assert.deepEqual(openai?.items.map((item) => item.id), ["zzz-free", "aaa-paid"])
  assert.deepEqual(freeFirst(options).map((option) => option.id), ["zzz-free", "aaa-paid", "mid"])
  assert.deepEqual(freeModelOptions(options, "").map((option) => option.key), ["openai/zzz-free"])
  assert.deepEqual(freeModelOptions(options, "zzz").map((option) => option.key), ["openai/zzz-free"])
  assert.equal(freeModelOptions(options, "aaa").length, 0)
})

test("selector: agrupa por proveedor con el actual primero, busca sin guiones y aplana en orden", () => {
  const options = modelOptionsFromRaw({
    data: [
      rawModel({ id: "zprovider/zeta", modelID: "zeta", providerID: "zprovider", name: "Zeta" }),
      rawModel({ id: "openai/gpt-x", modelID: "gpt-x", providerID: "openai", name: "GPT X" }),
      rawModel({}),
    ],
  })
  const current = { providerID: "openai", id: "gpt-x" }
  const groups = groupModelOptions(options, "", current)
  assert.deepEqual(groups.map((group) => group.providerID), ["openai", "opencode", "zprovider"])
  assert.deepEqual(flattenedModelKeys(groups), ["openai/gpt-x", "opencode/big-pickle", "zprovider/zeta"])
  assert.deepEqual(groupModelOptions(options, "bigpickle", current).map((group) => group.providerID), ["opencode"])
  assert.deepEqual(groupModelOptions(options, "gpt x", current).map((group) => group.providerID), ["openai"])
  assert.equal(groupModelOptions(options, "no-existe", current).length, 0)
})

test("selector: el nombre visible sale del catálogo, el contexto se abrevia y la marca sale del proveedor", () => {
  const options = modelOptionsFromRaw({ data: [rawModel({}), rawModel({ id: "openrouter/openai/gpt-y", modelID: "openai/gpt-y", providerID: "openrouter", name: "GPT Y" })] })
  assert.equal(modelDisplayName({ providerID: "opencode", id: "big-pickle" }, options), "Big Pickle")
  assert.equal(modelDisplayName({ providerID: "openrouter", id: "openai/gpt-y" }, options), "GPT Y")
  assert.equal(modelDisplayName({ providerID: "openrouter", id: "otro/modelo" }, options), "otro/modelo")
  assert.equal(modelDisplayName({ providerID: "openai", id: "gpt-z" }, options), "openai/gpt-z")
  assert.equal(formatModelRef({ providerID: "openrouter", id: "openai/gpt-y" }), "openai/gpt-y")
  assert.equal(modelDisplayName(undefined, options), undefined)
  assert.equal(formatContextSize(128000), "128K")
  assert.equal(formatContextSize(1048576), "1M")
  assert.equal(formatContextSize(200000), "200K")
  assert.equal(formatContextSize(undefined), "")
  assert.equal(providerInitials("OpenRouter"), "OP")
  assert.equal(providerInitials("GitHub Copilot"), "GC")
  assert.equal(providerInitials("OpenCode Zen"), "OZ")
})

test("selector: solo Muse Ember 1.1 Free y su respaldo SubQ Savant son elegibles; el resto se filtra fuera", () => {
  assert.equal(isAllowedModelOption({ providerID: "openrouter", id: "meta/muse-ember-1.1:free" }), true)
  assert.equal(isAllowedModelOption({ providerID: "opencode", id: "muse-ember-1.1-free" }), true)
  assert.equal(isAllowedModelOption({ providerID: "opencode", id: "subq-savant-1.4-free" }), true)
  assert.equal(isAllowedModelOption({ providerID: "openai", id: "gpt-x" }), false)
  assert.equal(isAllowedModelOption({ providerID: "openrouter", id: "openai/gpt-y:free" }), false)
})

test("selector: el modelo por defecto se lee envuelto en data o directo", () => {
  assert.equal(modelOptionFromRaw({ data: rawModel({}) })?.key, "opencode/big-pickle")
  assert.equal(modelOptionFromRaw(rawModel({}))?.key, "opencode/big-pickle")
  assert.equal(modelOptionFromRaw({ data: [] }), undefined)
  assert.equal(modelOptionFromRaw(null), undefined)
})
