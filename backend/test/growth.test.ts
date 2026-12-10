import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { AssetPipelineService } from "../src/services/promotion/AssetPipelineService.js"
import { ReplyInboxService } from "../src/services/promotion/ReplyInboxService.js"
import { CampaignBudgetService, ChannelMetricsService, CopyLibraryService, PublicationRegistryService } from "../src/services/promotion/GrowthServices.js"
import { WorkspaceService } from "../src/services/promotion/WorkspaceService.js"
import { CampaignStore } from "../src/services/promotion/CampaignStore.js"
import { DraftService } from "../src/services/promotion/DraftService.js"

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "medfex-growth-"))
  const campaignsDir = join(dir, "campaigns")
  const store = new CampaignStore(campaignsDir)
  const campaign = store.save(new WorkspaceService(campaignsDir).createWorkspace({ prompt: "promociona mi app", appName: "GrowthApp", channelIDs: ["product-hunt"] }))
  return { dir, store, campaign }
}

test("AssetPipeline marca existentes y faltantes por canal", () => {
  const { store, campaign } = fixture()
  writeFileSync(join(campaign.workspaceDir, "resources", "logo.png"), "x")
  const plan = new AssetPipelineService(store).plan(campaign.id)
  assert.ok(plan.tasks.some((t) => t.kind === "logo" && t.action === "existing"))
  assert.ok(plan.tasks.some((t) => t.kind === "gallery" && t.action === "capture"))
  assert.ok(plan.missing >= 1)
})

test("Inbox sugiere respuesta sin modelo (fallback) y la guarda", async () => {
  const { store, campaign } = fixture()
  const inbox = new ReplyInboxService(store)
  const reply = inbox.add(campaign.id, { channelID: "product-hunt", author: "ana", text: "¿Tiene modo offline?" })
  const suggested = await inbox.suggest(campaign.id, reply.id)
  assert.equal(suggested.status, "suggested")
  assert.ok(suggested.suggestedReply!.length > 10)
})

test("Métricas suben el boost; registro anti-duplicados detecta el mismo título", () => {
  const { dir, campaign } = fixture()
  const metrics = new ChannelMetricsService(dir)
  assert.equal(metrics.boostFor("product-hunt"), 0)
  metrics.record({ channelID: "product-hunt", campaignID: campaign.id, status: "published", quality: 5, signups: 40, url: "https://example.com/ph" })
  assert.ok(metrics.boostFor("product-hunt") >= 4)

  const registry = new PublicationRegistryService(dir)
  registry.record({ appUrl: "https://growth.example", channelID: "product-hunt", title: "GrowthApp — haz X", url: "https://ph.example/x", campaignID: campaign.id })
  const dup = registry.check({ appUrl: "https://growth.example/", channelID: "product-hunt", title: "GrowthApp — haz X" })
  assert.equal(dup.duplicate, true)
  const fresh = registry.check({ appUrl: "https://growth.example", channelID: "product-hunt", title: "Otro título distinto" })
  assert.equal(fresh.duplicate, false)
  assert.ok("warning" in fresh)
})

test("Copy library, variantes A/B y presupuesto con tope", async () => {
  const { dir, store, campaign } = fixture()
  const copies = new CopyLibraryService(dir)
  copies.save({ channelID: "product-hunt", title: "T1", body: "B1", performance: "top3" })
  assert.equal(copies.list("product-hunt").length, 1)

  store.update(campaign.id, { sessionID: "ses_growth" })
  const drafts = new DraftService(store)
  const draft = drafts.create(campaign.id, { channelID: "product-hunt", title: "Principal", body: "Cuerpo A" })
  const withVariant = drafts.addVariant(campaign.id, draft.id, { label: "B", title: "Alternativo", body: "Cuerpo B" })
  assert.equal(withVariant.variants?.length, 1)

  const budgets = new CampaignBudgetService(dir, store, { get: async () => ({ cost: { amount: 12.5 }, tokens: { input: 1000, output: 200 } }) } as never)
  budgets.setCap(campaign.id, 10)
  const usage = await budgets.usage(campaign.id)
  assert.equal(usage.spentUsd, 12.5)
  assert.equal(usage.overBudget, true)
})
