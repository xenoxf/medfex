import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ChannelCatalogService, accessOf, costTierOf, loginTierOf } from "../src/services/promotion/ChannelCatalogService.js"
import { classifyPromotion, primaryLinkOf, targetKeyOf, targetNameOf, targetUrlOf } from "../src/services/promotion/promotionTarget.js"
import { WorkspaceService } from "../src/services/promotion/WorkspaceService.js"
import { CampaignStore } from "../src/services/promotion/CampaignStore.js"
import { PromotionService } from "../src/services/promotion/PromotionService.js"
import { PublicationRegistryService } from "../src/services/promotion/GrowthServices.js"
import { LandingService } from "../src/services/landing/LandingService.js"
import type { PromotionCategory, PromotionGoal } from "../src/types/promotion.js"

function tmp() {
  return mkdtempSync(join(tmpdir(), "medfex-universal-"))
}

test("clasificación universal: los ejemplos del encargo caen en su mercado y objetivo", () => {
  const cases: Array<[string, PromotionCategory, PromotionGoal]> = [
    ["I am a freelance programmer looking for clients.", "freelance", "clients"],
    ["Soy programador freelance y busco clientes.", "freelance", "clients"],
    ["I want to sell my handmade clothing.", "product-for-sale", "sales"],
    ["Promote my restaurant in Cali.", "business", "customers"],
    ["Promociona mi restaurante en Cali, necesito más clientes.", "business", "clients"],
    ["I offer web development services.", "professional-services", "clients"],
    ["I need more customers for my cleaning business.", "professional-services", "clients"],
    ["I want to promote my YouTube channel.", "creators", "audience"],
    ["Help me sell my online course.", "education", "sales"],
    ["I am looking for remote freelance contracts.", "freelance", "freelance-contracts"],
    ["Promote my real estate agency.", "real-estate", "leads"],
    ["I want to launch my new electronics store.", "product-for-sale", "launch"],
    ["I need visibility for my photography portfolio.", "creators", "visibility"],
    ["busco trabajo remoto como diseñador", "employment", "employment"],
    ["quiero que promociones mi app de notas", "technology", "signups"],
  ]
  for (const [prompt, category, goal] of cases) {
    const profile = classifyPromotion({ prompt })
    assert.equal(profile.category, category, prompt)
    assert.equal(profile.goal, goal, prompt)
  }
})

test("clasificación: lo que no encaja en nada es custom, no una app forzada", () => {
  const profile = classifyPromotion({ prompt: "quiero visibilidad para mi club de ajedrez del barrio" })
  assert.equal(profile.category, "custom")
  assert.equal(profile.goal, "visibility")
})

test("clasificación: categoría/objetivo declarados mandan sobre la detección; basura declarada se ignora", () => {
  const declared = classifyPromotion({ prompt: "promociona mi app", category: "business", goal: "bookings", targetCategory: "mi chiringuito" })
  assert.equal(declared.category, "business")
  assert.equal(declared.goal, "bookings")
  const bogus = classifyPromotion({ prompt: "promociona mi restaurante", category: "inventado" as never, goal: "ganar dinero" as never })
  assert.equal(bogus.category, "business")
})

test("helpers universales con compatibilidad legacy appName/appUrl", () => {
  assert.equal(targetNameOf({ targetName: "Tienda Luna", appName: "Vieja" }), "Tienda Luna")
  assert.equal(targetNameOf({ appName: "Vieja" }), "Vieja")
  assert.equal(targetUrlOf({ targetUrl: "https://nueva.example", appUrl: "https://vieja.example" }), "https://nueva.example")
  assert.equal(targetUrlOf({ appUrl: "https://vieja.example" }), "https://vieja.example")
  assert.equal(primaryLinkOf({ prompt: "x", githubRepo: "https://github.com/x/y" }), "https://github.com/x/y")
  assert.equal(targetKeyOf({ targetUrl: "https://Mitienda.example/" }), targetKeyOf({ appUrl: "https://mitienda.example" }))
})

test("catálogo: todo canal declara acceso, coste, categorías y objetivos coherentes", () => {
  const catalog = new ChannelCatalogService()
  const ids = new Set<string>()
  for (const channel of catalog.list()) {
    assert.equal(ids.has(channel.id), false, `id duplicado ${channel.id}`)
    ids.add(channel.id)
    assert.ok(channel.access, `${channel.id} sin access`)
    assert.ok(channel.costTier, `${channel.id} sin costTier`)
    assert.ok(accessOf(channel) === channel.access && costTierOf(channel) === channel.costTier, channel.id)
    assert.ok(channel.categories && channel.categories.length > 0, `${channel.id} sin categorías`)
    assert.ok(channel.goals && channel.goals.length > 0, `${channel.id} sin objetivos`)
    if (channel.access === "no-account") {
      assert.equal(loginTierOf(channel), "none", channel.id)
      assert.equal(channel.needsAccount, false, channel.id)
    }
    if (channel.access === "paid-account") assert.equal(channel.costTier, "paid", channel.id)
    if (!channel.needsAccount) assert.equal(loginTierOf(channel), "none", channel.id)
  }
  assert.ok(catalog.list().length >= 60, `catálogo amplio, ahora ${catalog.list().length}`)
  for (const id of ["contra", "upwork", "google-business", "yelp", "etsy", "ebay", "facebook-marketplace", "behance", "meetup", "eventbrite", "wellfound", "remoteok", "udemy", "tiktok", "instagram", "openalternative", "slant", "clutch"]) {
    assert.ok(catalog.get(id), `falta ${id}`)
  }
})

test("catálogo sin login: los canales nuevos se publican sin cuenta ni sesión de la persona", () => {
  const catalog = new ChannelCatalogService()
  for (const id of ["share-your-startup", "ignlab-launch", "sololaunch", "hype-star", "thesaasdir", "saaslineup", "thedevtoolsdir", "mcp-directory", "podcastindex", "console-dev"]) {
    const channel = catalog.get(id)
    assert.ok(channel, `falta ${id}`)
    assert.equal(channel.needsAccount, false, id)
    assert.equal(loginTierOf(channel), "none", id)
    assert.ok(channel.access === "no-account" || channel.access === "manual-submission", `${id} acceso ${channel.access}`)
  }
  const withoutLogin = catalog.list().filter((c) => loginTierOf(c) === "none")
  assert.ok(withoutLogin.length >= 11, `sin login ahora ${withoutLogin.length}`)
})

test("recomendación por mercado: restaurante, freelance, ropa artesanal, curso y canal", () => {
  const catalog = new ChannelCatalogService()
  const restaurant = catalog.recommend({ prompt: "Promote my restaurant in Cali" }, 12).map((c) => c.id)
  assert.ok(restaurant.includes("yelp"), restaurant.join(","))
  assert.ok(restaurant.includes("google-business"), restaurant.join(","))
  assert.notEqual(restaurant[0], "hacker-news")
  assert.notEqual(restaurant[0], "devhunt")

  const freelance = catalog.recommend({ prompt: "I am a freelance programmer looking for clients" }, 12).map((c) => c.id)
  assert.ok(freelance.includes("contra"), freelance.join(","))
  assert.ok(freelance.includes("upwork") || freelance.includes("freelancer-com"), freelance.join(","))

  const clothing = catalog.recommend({ prompt: "I want to sell my handmade clothing" }, 12).map((c) => c.id)
  assert.ok(clothing.includes("etsy"), clothing.join(","))

  const course = catalog.recommend({ prompt: "Help me sell my online course" }, 12).map((c) => c.id)
  assert.ok(course.includes("udemy"), course.join(","))

  const channel = catalog.recommend({ prompt: "I want to promote my YouTube channel" }, 12).map((c) => c.id)
  assert.ok(channel.includes("youtube-shorts") || channel.includes("tiktok"), channel.join(","))

  const legacy = catalog.recommend({ prompt: "mi herramienta para developers en github, un sdk" }).map((c) => c.id)
  assert.ok(legacy.includes("devhunt"), legacy.join(","))
})

test("brief universal: nombre, enlace principal, categoría, objetivo, zona y servicios; legacy sigue funcionando", () => {
  const dir = tmp()
  const ws = new WorkspaceService(join(dir, "campaigns"))
  const campaign = ws.createWorkspace({
    prompt: "Promociona mi restaurante en Cali",
    targetName: "Restaurante Cali",
    targetUrl: "https://restaurante.cali.example",
    category: "business",
    goal: "bookings",
    location: "Cali",
    services: ["comida a domicilio", "reservas"],
    contactEmail: "hola@restaurante.example",
  })
  const brief = readFileSync(campaign.briefPath, "utf8")
  assert.match(brief, /# Brief de promoción — Restaurante Cali/)
  assert.match(brief, /- Nombre: Restaurante Cali/)
  assert.match(brief, /- Enlace principal: https:\/\/restaurante\.cali\.example/)
  assert.match(brief, /- Categoría: business/)
  assert.match(brief, /declarada por la persona/)
  assert.match(brief, /- Objetivo: bookings/)
  assert.match(brief, /- Ubicación\/zona: Cali/)
  assert.match(brief, /- Servicios\/oferta: comida a domicilio; reservas/)
  assert.match(brief, /websiteMode=existing/)
  assert.match(brief, /FASE 1 \(cero clics\)/)

  const legacy = ws.createWorkspace({ prompt: "quiero que promociones mi app", appName: "MiApp Vieja", appUrl: "https://miapp.example" })
  const legacyBrief = readFileSync(legacy.briefPath, "utf8")
  assert.match(legacyBrief, /- Nombre: MiApp Vieja/)
  assert.match(legacyBrief, /- Enlace principal: https:\/\/miapp\.example/)
  assert.match(legacyBrief, /- Categoría: technology/)
})

test("kickoff universal: anuncia categoría/objetivo, acceso de cada canal y respeta las fases", () => {
  const catalog = new ChannelCatalogService()
  const promotion = new PromotionService({ channels: catalog } as never)
  const kickoff = promotion.buildKickoffPrompt({
    id: "abc",
    channelIDs: ["contra", "google-business"],
    input: { prompt: "Promociona mi restaurante en Cali, quiero reservas", targetName: "Restaurante Cali" },
  } as never)
  assert.match(kickoff, /categoría=business/)
  assert.match(kickoff, /objetivo=bookings/)
  assert.match(kickoff, /Google Business/)
  assert.match(kickoff, /Contra/)
  assert.match(kickoff, /acceso free-account\/coste free/)
  assert.match(kickoff, /\[sesión de la persona \(solo al final\)\] Google Business Profile/)
  assert.match(kickoff, /FASE 1 — CERO CLICS/)
  assert.match(kickoff, /nunca fuerces a tratarlo como una app/)
})

test("CampaignStore.updateInput valida categoría y objetivo", () => {
  const dir = tmp()
  const campaignsDir = join(dir, "campaigns")
  const ws = new WorkspaceService(campaignsDir)
  const store = new CampaignStore(campaignsDir)
  const campaign = store.save(ws.createWorkspace({ prompt: "promociona mi restaurante" }))
  assert.throws(() => store.updateInput(campaign.id, { category: "inventado" as never }), /category inválida/)
  assert.throws(() => store.updateInput(campaign.id, { goal: "ganar mucho" as never }), /goal inválido/)
  const updated = store.updateInput(campaign.id, { category: "custom", goal: "visibility" })
  assert.equal(updated.input.category, "custom")
  assert.equal(updated.input.goal, "visibility")
})

test("anti-duplicados: la misma oferta por URL universal o legacy es duplicado", () => {
  const dir = tmp()
  const registry = new PublicationRegistryService(dir)
  registry.record({ targetUrl: "https://mitienda.example", channelID: "etsy", title: "Vendo ropa artesanal", url: "https://etsy.example/x", campaignID: "c1" })
  const dup = registry.check({ appUrl: "https://mitienda.example/", channelID: "etsy", title: "Vendo ropa artesanal" })
  assert.equal(dup.duplicate, true)
})

test("landing universal: usa nombre y enlace principal también sin campos legacy", () => {
  const dir = tmp()
  const campaignsDir = join(dir, "campaigns")
  const ws = new WorkspaceService(campaignsDir)
  const store = new CampaignStore(campaignsDir)
  const campaign = store.save(ws.createWorkspace({ prompt: "promociona mi tienda", targetName: "Tienda Luna", targetUrl: "https://tienda.example/catalogo", websiteMode: "create" }))
  const landing = new LandingService({
    campaigns: store,
    sessions: {} as never,
    mcp: {} as never,
    connectors: {} as never,
  })
  const html = readFileSync(join(landing.generate(campaign.id).localDir, "index.html"), "utf8")
  assert.match(html, /Tienda Luna/)
  assert.match(html, /href="https:\/\/tienda\.example\/catalogo"/)
})
