import type { Route } from "../http/ApiServer.js"
import type { AppContainer } from "../container.js"

/**
 * API de promoción (lo que la futura UI consumirá con 4 funciones):
 *   startCampaign(input)                -> POST /api/promotion/campaigns
 *   sendKickoff(campaignID)             -> POST /api/promotion/campaigns/:id/prompt
 *   approvePublish(campaignID, draftID) -> POST /api/promotion/campaigns/:id/drafts/:draftID/approve
 *   listDrafts / toolchain / audit      -> GETs de abajo
 */
export function promotionRoutes(c: AppContainer): Route[] {
  const { promotion, channels, campaignsStore, drafts, accounts, audit, approvals, connectors, landing } = c
  return [
    { method: "GET", pattern: "/api/promotion/channels", handler: ({ query }) => channels.list((query.get("kind") as never) ?? undefined) },
    { method: "GET", pattern: "/api/promotion/channels/recommended", handler: ({ query }) => promotion.recommendChannels({ prompt: query.get("prompt") ?? "", audienceHint: query.get("audience") ?? undefined, tagline: query.get("tagline") ?? undefined, appName: query.get("app") ?? undefined }, Number(query.get("limit") ?? 6)) },
    { method: "GET", pattern: "/api/promotion/channels/:channelID", handler: ({ params }) => channels.get(params.channelID!) ?? { error: "canal no encontrado" } },

    { method: "POST", pattern: "/api/promotion/campaigns", handler: ({ body }) => promotion.startCampaign(body) },
    { method: "GET", pattern: "/api/promotion/campaigns", handler: () => campaignsStore.list() },
    { method: "GET", pattern: "/api/promotion/campaigns/:campaignID", handler: ({ params }) => campaignsStore.get(params.campaignID!) },
    { method: "PATCH", pattern: "/api/promotion/campaigns/:campaignID", handler: ({ params, body }) => campaignsStore.update(params.campaignID!, body) },
    { method: "POST", pattern: "/api/promotion/campaigns/:campaignID/prompt", handler: ({ params, body }) => promotion.promptCampaign(params.campaignID!, body?.text) },
    { method: "GET", pattern: "/api/promotion/campaigns/:campaignID/drafts", handler: ({ params }) => drafts.list(params.campaignID!) },
    { method: "POST", pattern: "/api/promotion/campaigns/:campaignID/drafts", handler: ({ params, body }) => drafts.create(params.campaignID!, body) },
    { method: "GET", pattern: "/api/promotion/campaigns/:campaignID/drafts/:draftID", handler: ({ params }) => drafts.get(params.campaignID!, params.draftID!) },
    { method: "PATCH", pattern: "/api/promotion/campaigns/:campaignID/drafts/:draftID", handler: ({ params, body }) => drafts.update(params.campaignID!, params.draftID!, body) },
    { method: "POST", pattern: "/api/promotion/campaigns/:campaignID/drafts/:draftID/approve", handler: ({ params }) => promotion.approveDraftForPublish(params.campaignID!, params.draftID!) },
    { method: "GET", pattern: "/api/promotion/campaigns/:campaignID/accounts", handler: ({ params }) => accounts.list(params.campaignID!) },
    { method: "POST", pattern: "/api/promotion/campaigns/:campaignID/accounts", handler: ({ params, body }) => accounts.register(params.campaignID!, body) },

    { method: "POST", pattern: "/api/promotion/permissions/decide", handler: ({ body }) => approvals.decide(body) },
    { method: "GET", pattern: "/api/promotion/audit", handler: ({ query }) => audit.list({ campaignID: query.get("campaignID") ?? undefined, limit: Number(query.get("limit") ?? 200) }) },
    { method: "GET", pattern: "/api/promotion/toolchain", handler: ({ query }) => promotion.toolchain(query.get("campaignID") ?? undefined) },

    // --- Conectores (botón "Conectar con X", estilo ChatGPT) y landing ---
    { method: "GET", pattern: "/api/promotion/connectors", handler: () => connectors.list() },
    { method: "GET", pattern: "/api/promotion/connectors/:platform/access-path", handler: ({ params, query }) => ({ platform: params.platform, paths: connectors.accessPaths(params.platform!, { computerUseReliable: query.get("computerUseReliable") !== "false" }) }) },
    { method: "GET", pattern: "/api/promotion/connectors/:platform", handler: ({ params }) => connectors.get(params.platform!) ?? { error: "plataforma no encontrada" } },
    { method: "POST", pattern: "/api/promotion/connectors/:platform/connect-intent", handler: ({ params }) => connectors.connectIntent(params.platform!) },
    { method: "POST", pattern: "/api/promotion/campaigns/:campaignID/landing/generate", handler: ({ params }) => landing.generate(params.campaignID!) },
    { method: "GET", pattern: "/api/promotion/campaigns/:campaignID/landing", handler: ({ params }) => landing.list(params.campaignID!) },
    { method: "POST", pattern: "/api/promotion/campaigns/:campaignID/landing/deploy", handler: ({ params, body }) => landing.deploy(params.campaignID!, body.platform, { computerUseReliable: body.computerUseReliable }) },
  ]
}
