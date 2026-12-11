import type { ModelOptionDTO, ModelRefDTO } from "../../types/backend"

type RawRecord = Record<string, unknown>

function asRecord(value: unknown): RawRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as RawRecord) : {}
}

function stringField(record: RawRecord, field: string): string {
  const value = record[field]
  return typeof value === "string" ? value.trim() : ""
}

export function modelOptionKey(ref: { providerID: string; id: string }): string {
  return `${ref.providerID}/${ref.id}`
}

export function formatModelRef(ref: ModelRefDTO): string {
  return ref.providerID === "openrouter" ? ref.id : `${ref.providerID}/${ref.id}`
}

export function providerDisplayName(providerID: string, providerNames: Map<string, string>): string {
  const known = providerNames.get(providerID)
  if (known) return known
  return providerID
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
    .trim() || providerID
}

export function providerNamesFromRaw(raw: unknown): Map<string, string> {
  const names = new Map<string, string>()
  const root = asRecord(raw)
  const list = Array.isArray(root.data) ? root.data : Array.isArray(raw) ? raw : []
  for (const entry of list) {
    const record = asRecord(entry)
    const id = stringField(record, "id") || stringField(record, "providerID")
    const name = stringField(record, "name")
    if (id && name) names.set(id, name)
  }
  return names
}

function costInputOf(cost: unknown): number | undefined {
  if (Array.isArray(cost)) {
    for (const entry of cost) {
      const value = asRecord(entry).input
      if (typeof value === "number" && Number.isFinite(value)) return value
    }
    return undefined
  }
  const value = asRecord(cost).input
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

function isFreeModel(providerID: string, id: string, cost: unknown): boolean {
  if (id.endsWith(":free")) return true
  if (providerID === "opencode") {
    const input = costInputOf(cost)
    return input === undefined || input === 0
  }
  if (!Array.isArray(cost) || cost.length === 0) return false
  return cost.every((entry) => {
    const record = asRecord(entry)
    const input = typeof record.input === "number" ? record.input : undefined
    const output = typeof record.output === "number" ? record.output : undefined
    return input !== undefined && output !== undefined && input === 0 && output === 0
  })
}

function selectableModelFromRaw(raw: unknown, providerNames: Map<string, string>): ModelOptionDTO | undefined {
  const record = asRecord(raw)
  if (record.enabled === false) return undefined
  if (typeof record.status === "string" && record.status.toLowerCase() === "deprecated") return undefined
  const type = stringField(record, "type").toLowerCase()
  if (type && type !== "chat") return undefined
  const capabilities = asRecord(record.capabilities)
  if (capabilities.tools === false) return undefined
  const providerRecord = asRecord(record.provider)
  const providerID = stringField(record, "providerID") || stringField(providerRecord, "id")
  const rawID = stringField(record, "id")
  const modelID = stringField(record, "modelID")
  const providerFromID = !providerID && rawID.includes("/") ? rawID.slice(0, rawID.indexOf("/")) : providerID
  if (!providerFromID) return undefined
  const id = modelID || (rawID.startsWith(`${providerFromID}/`) ? rawID.slice(providerFromID.length + 1) : rawID)
  if (!id) return undefined
  const name = stringField(record, "name") || id
  const providerName = stringField(providerRecord, "name") || providerDisplayName(providerFromID, providerNames)
  const limit = asRecord(record.limit)
  const contextLimit = typeof limit.context === "number" && Number.isFinite(limit.context) && limit.context > 0 ? limit.context : undefined
  return {
    key: modelOptionKey({ providerID: providerFromID, id }),
    providerID: providerFromID,
    providerName,
    id,
    name,
    free: isFreeModel(providerFromID, id, record.cost),
    latest: record.latest === true,
    contextLimit,
  }
}

export function modelOptionsFromRaw(raw: unknown, providerNames: Map<string, string> = new Map()): ModelOptionDTO[] {
  const root = asRecord(raw)
  const list = Array.isArray(root.data) ? root.data : Array.isArray(raw) ? raw : []
  const seen = new Set<string>()
  const options: ModelOptionDTO[] = []
  for (const entry of list) {
    const option = selectableModelFromRaw(entry, providerNames)
    if (!option || seen.has(option.key)) continue
    seen.add(option.key)
    options.push(option)
  }
  return options.sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key))
}

export function modelOptionFromRaw(raw: unknown, providerNames: Map<string, string> = new Map()): ModelOptionDTO | undefined {
  const root = asRecord(raw)
  const candidate = root.data !== undefined ? root.data : raw
  if (Array.isArray(candidate)) return candidate.length ? selectableModelFromRaw(candidate[0], providerNames) : undefined
  return selectableModelFromRaw(candidate, providerNames)
}

export function normalizeModelSearch(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ")
}

export function compactModelSearch(value: string): string {
  return normalizeModelSearch(value).replaceAll(" ", "")
}

export function matchesModelSearch(query: string, values: string[]): boolean {
  const search = normalizeModelSearch(query)
  if (!search) return true
  const compact = compactModelSearch(query)
  return values.some((value) => normalizeModelSearch(value).includes(search) || compactModelSearch(value).includes(compact))
}

export interface ModelGroup {
  providerID: string
  providerName: string
  items: ModelOptionDTO[]
}

export function freeFirst(options: ModelOptionDTO[]): ModelOptionDTO[] {
  return [...options].sort((a, b) =>
    Number(b.free) - Number(a.free) ||
    a.name.localeCompare(b.name) ||
    a.key.localeCompare(b.key),
  )
}

export function freeModelOptions(options: ModelOptionDTO[], query: string): ModelOptionDTO[] {
  const free = options.filter((option) => option.free)
  const filtered = query.trim()
    ? free.filter((option) => matchesModelSearch(query, [option.name, option.id, option.providerName, option.providerID]))
    : free
  return filtered.sort((a, b) => a.providerName.localeCompare(b.providerName) || a.name.localeCompare(b.name) || a.key.localeCompare(b.key))
}

export function groupModelOptions(options: ModelOptionDTO[], query: string, current?: ModelRefDTO): ModelGroup[] {
  const filtered = query.trim()
    ? options.filter((option) => matchesModelSearch(query, [option.name, option.id, option.providerName, option.providerID]))
    : options
  const byProvider = new Map<string, ModelGroup>()
  for (const option of filtered) {
    const group = byProvider.get(option.providerID) ?? { providerID: option.providerID, providerName: option.providerName, items: [] }
    group.items.push(option)
    byProvider.set(option.providerID, group)
  }
  for (const group of byProvider.values()) group.items = freeFirst(group.items)
  return [...byProvider.values()].sort((a, b) => {
    if (current && a.providerID === current.providerID && b.providerID !== current.providerID) return -1
    if (current && b.providerID === current.providerID && a.providerID !== current.providerID) return 1
    return a.providerName.localeCompare(b.providerName) || a.providerID.localeCompare(b.providerID)
  })
}

export function flattenedModelKeys(groups: ModelGroup[]): string[] {
  return groups.flatMap((group) => group.items.map((item) => item.key))
}

export function formatContextSize(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return ""
  const trim = (amount: number) => (Number.isInteger(amount) ? String(amount) : amount.toFixed(1).replace(/\.0$/, ""))
  if (value >= 1_000_000) return `${trim(Math.round((value / 1_000_000) * 10) / 10)}M`
  if (value >= 1_000) return `${trim(Math.round((value / 1_000) * 10) / 10)}K`
  return String(value)
}

export function providerInitials(providerName: string): string {
  const words = providerName.trim().split(/\s+/).filter(Boolean)
  if (words.length >= 2) return `${words[0]![0] ?? ""}${words[1]![0] ?? ""}`.toUpperCase()
  const word = words[0] ?? ""
  return word.slice(0, 2).toUpperCase()
}

export function modelDisplayName(current: ModelRefDTO | undefined, options: ModelOptionDTO[]): string | undefined {
  if (!current) return undefined
  const match = options.find((option) => option.key === modelOptionKey(current))
  return match ? match.name : formatModelRef(current)
}
