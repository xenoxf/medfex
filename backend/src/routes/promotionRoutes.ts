import type { Route } from "../transport/RequestDispatcher.js"
import type { AppContainer } from "../container.js"
import { notFound } from "../services/errors.js"

export function promotionRoutes(c: AppContainer): Route[] {
  const { promotion, channels, campaignsStore, drafts, accounts, audit, approvals, connectors, landing, notifications, schedules, assets, replies, metrics, copyLibrary, publications, catalogHealth, budgets, library, doctor } = c
  const qnum = (v: string | null, fallback: number) => {
    if (v === null) return fallback
    const n = Number(v)
    return Number.isFinite(n) ? n : fallback
  }
  return [
    { method: "GET", pattern: "/api/promotion/channels", handler: ({ query }) => channels.list((query.get("kind") as never) ?? undefined) },
    { method: "GET", pattern: "/api/promotion/channels/recommended", handler: ({ query }) => promotion.recommendChannels({ prompt: query.get("prompt") ?? "", audienceHint: query.get("audience") ?? undefined, tagline: query.get("tagline") ?? undefined, appName: query.get("app") ?? undefined, targetName: query.get("name") ?? query.get("target") ?? undefined, targetUrl: query.get("url") ?? query.get("targetUrl") ?? undefined, targetCategory: query.get("targetCategory") ?? undefined, category: (query.get("category") as never) ?? undefined, goal: (query.get("goal") as never) ?? undefined, location: query.get("location") ?? undefined }, qnum(query.get("limit"), 6)) },
    { method: "GET", pattern: "/api/promotion/channels/health", handler: ({ query }) => catalogHealth.check(query.get("refresh") === "true") },
    { method: "GET", pattern: "/api/promotion/channels/:channelID", handler: ({ params }) => { const channel = channels.get(params.channelID!); if (!channel) throw notFound(`Canal ${params.channelID}`); return channel } },

    { method: "POST", pattern: "/api/promotion/campaigns", handler: ({ body }) => promotion.startCampaign(body) },
    { method: "GET", pattern: "/api/promotion/campaigns", handler: () => campaignsStore.list() },
    { method: "GET", pattern: "/api/promotion/campaigns/:campaignID", handler: ({ params }) => campaignsStore.get(params.campaignID!) },
    { method: "PATCH", pattern: "/api/promotion/campaigns/:campaignID", handler: ({ params, body }) => campaignsStore.update(params.campaignID!, body) },
    { method: "POST", pattern: "/api/promotion/campaigns/:campaignID/prompt", handler: ({ params, body }) => promotion.promptCampaign(params.campaignID!, body?.text, Array.isArray(body?.attachments) ? body.attachments : undefined) },
    { method: "DELETE", pattern: "/api/promotion/campaigns/:campaignID", handler: ({ params }) => promotion.deleteCampaign(params.campaignID!) },
    { method: "GET", pattern: "/api/promotion/campaigns/:campaignID/drafts", handler: ({ params }) => drafts.list(params.campaignID!) },
    { method: "POST", pattern: "/api/promotion/campaigns/:campaignID/drafts", handler: ({ params, body }) => drafts.create(params.campaignID!, body) },
    { method: "GET", pattern: "/api/promotion/campaigns/:campaignID/drafts/:draftID", handler: ({ params }) => drafts.get(params.campaignID!, params.draftID!) },
    { method: "PATCH", pattern: "/api/promotion/campaigns/:campaignID/drafts/:draftID", handler: ({ params, body }) => drafts.update(params.campaignID!, params.draftID!, body) },
    { method: "POST", pattern: "/api/promotion/campaigns/:campaignID/drafts/:draftID/approve", handler: ({ params }) => promotion.approveDraftForPublish(params.campaignID!, params.draftID!) },
    { method: "GET", pattern: "/api/promotion/campaigns/:campaignID/accounts", handler: ({ params }) => accounts.list(params.campaignID!) },
    { method: "POST", pattern: "/api/promotion/campaigns/:campaignID/accounts", handler: ({ params, body }) => accounts.register(params.campaignID!, body) },

    { method: "POST", pattern: "/api/promotion/permissions/decide", handler: ({ body }) => approvals.decide(body) },
    { method: "GET", pattern: "/api/promotion/audit", handler: ({ query }) => audit.list({ campaignID: query.get("campaignID") ?? undefined, limit: qnum(query.get("limit"), 200) }) },
    { method: "GET", pattern: "/api/promotion/toolchain", handler: ({ query }) => promotion.toolchain(query.get("campaignID") ?? undefined) },

    { method: "GET", pattern: "/api/promotion/connectors", handler: () => connectors.list() },
    { method: "GET", pattern: "/api/promotion/connectors/:platform/access-path", handler: ({ params, query }) => ({ platform: params.platform, paths: connectors.accessPaths(params.platform!, { computerUseReliable: query.get("computerUseReliable") !== "false" }) }) },
    { method: "GET", pattern: "/api/promotion/connectors/:platform", handler: ({ params }) => { const platform = connectors.get(params.platform!); if (!platform) throw notFound(`Plataforma ${params.platform}`); return platform } },
    { method: "POST", pattern: "/api/promotion/connectors/:platform/connect-intent", handler: ({ params }) => connectors.connectIntent(params.platform!) },
    { method: "POST", pattern: "/api/promotion/campaigns/:campaignID/landing/generate", handler: ({ params }) => landing.generate(params.campaignID!) },
    { method: "GET", pattern: "/api/promotion/campaigns/:campaignID/landing", handler: ({ params }) => landing.list(params.campaignID!) },
    { method: "POST", pattern: "/api/promotion/campaigns/:campaignID/landing/deploy", handler: ({ params, body }) => landing.deploy(params.campaignID!, body.platform, { computerUseReliable: body.computerUseReliable }) },

    { method: "GET", pattern: "/api/promotion/schedules", handler: ({ query }) => schedules.list(query.get("campaignID") ?? undefined) },
    { method: "POST", pattern: "/api/promotion/campaigns/:campaignID/schedules", handler: ({ params, body }) => schedules.create(params.campaignID!, body) },
    { method: "DELETE", pattern: "/api/promotion/schedules/:jobID", handler: ({ params }) => schedules.cancel(params.jobID!) },
    { method: "POST", pattern: "/api/promotion/campaigns/:campaignID/queues", handler: ({ params, body }) => schedules.bookQueue(params.campaignID!, body) },
    { method: "POST", pattern: "/api/promotion/campaigns/:campaignID/weekly-review", handler: ({ params, body }) => schedules.weeklyReview(params.campaignID!, body?.firstInDays) },
    { method: "GET", pattern: "/api/promotion/notifications", handler: ({ query }) => notifications.list({ campaignID: query.get("campaignID") ?? undefined, unreadOnly: query.get("unread") === "true", limit: qnum(query.get("limit"), 100) }) },
    { method: "POST", pattern: "/api/promotion/notifications/:notificationID/read", handler: ({ params }) => ({ ok: notifications.markRead(params.notificationID!) }) },
    { method: "POST", pattern: "/api/promotion/notifications/read-all", handler: ({ body }) => ({ marked: notifications.markAllRead(body?.campaignID) }) },

    { method: "GET", pattern: "/api/promotion/campaigns/:campaignID/assets/plan", handler: ({ params }) => assets.plan(params.campaignID!) },
    { method: "GET", pattern: "/api/promotion/campaigns/:campaignID/replies", handler: ({ params, query }) => replies.list(params.campaignID!, (query.get("status") as never) ?? undefined) },
    { method: "POST", pattern: "/api/promotion/campaigns/:campaignID/replies", handler: ({ params, body }) => replies.add(params.campaignID!, body) },
    { method: "POST", pattern: "/api/promotion/campaigns/:campaignID/replies/:replyID/suggest", handler: ({ params }) => replies.suggest(params.campaignID!, params.replyID!) },
    { method: "PATCH", pattern: "/api/promotion/campaigns/:campaignID/replies/:replyID", handler: ({ params, body }) => replies.update(params.campaignID!, params.replyID!, body) },
    { method: "GET", pattern: "/api/promotion/library", handler: () => library.overview() },
    { method: "GET", pattern: "/api/promotion/metrics", handler: ({ query }) => metrics.list(query.get("channelID") ?? undefined) },
    { method: "POST", pattern: "/api/promotion/metrics", handler: ({ body }) => metrics.record(body) },
    { method: "GET", pattern: "/api/promotion/copy-library", handler: ({ query }) => copyLibrary.list(query.get("channelID") ?? undefined) },
    { method: "POST", pattern: "/api/promotion/copy-library", handler: ({ body }) => copyLibrary.save(body) },
    { method: "POST", pattern: "/api/promotion/publications/check", handler: ({ body }) => publications.check(body) },
    { method: "POST", pattern: "/api/promotion/publications", handler: ({ body }) => publications.record(body) },
    { method: "GET", pattern: "/api/promotion/campaigns/:campaignID/budget", handler: ({ params }) => budgets.usage(params.campaignID!) },
    { method: "POST", pattern: "/api/promotion/campaigns/:campaignID/budget/cap", handler: async ({ params, body }) => { budgets.setCap(params.campaignID!, body.capUsd); return budgets.usage(params.campaignID!) } },
    { method: "POST", pattern: "/api/promotion/campaigns/:campaignID/drafts/:draftID/variants", handler: ({ params, body }) => drafts.addVariant(params.campaignID!, params.draftID!, body) },
    { method: "GET", pattern: "/api/promotion/doctor", handler: () => doctor.run() },
  ]
}
