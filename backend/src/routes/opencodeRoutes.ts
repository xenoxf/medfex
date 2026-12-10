import type { Route } from "../transport/RequestDispatcher.js"
import type { AppContainer } from "../container.js"

/**
 * Rutas del backend local, servidas por el RequestDispatcher.
 * La webview nunca las llama directo: React -> invoke('api_request') -> Rust
 * -> frames IPC por tubería al worker (en dev sin Tauri: HTTP loopback con token).
 * Verbos: GET lectura, POST acción, PATCH update, DELETE baja.
 */
export function opencodeRoutes(c: AppContainer): Route[] {
  const { sessions, permissions, agents, skills, commands, models, providers, projects, opencodeConfig, mcp, files, worktrees, websearch, forms, generate, references, hosts } = c
  const dir = (q: URLSearchParams) => q.get("directory") ?? undefined
  const num = (v: string | null) => (v ? Number(v) : undefined)

  return [
    { method: "GET", pattern: "/api/server/info", handler: () => hosts.serverInfo() },
    { method: "GET", pattern: "/api/host/status", handler: async () => ({ ready: hosts.ready, events: c.events.stats() }) },
    { method: "GET", pattern: "/api/events/recent", handler: ({ query }) => c.events.recent(Number(query.get("limit") ?? 100), query.get("since") ? Number(query.get("since")) : undefined) },

    // --- Sesiones ---
    { method: "GET", pattern: "/api/sessions", handler: ({ query }) => sessions.list({ limit: num(query.get("limit")), search: query.get("search") ?? undefined, archived: query.get("archived") ? query.get("archived") === "true" : undefined, directory: dir(query), parentID: query.get("parentID") }) },
    { method: "GET", pattern: "/api/sessions/active", handler: () => sessions.active() },
    { method: "POST", pattern: "/api/sessions", handler: ({ body }) => sessions.create(body) },
    { method: "GET", pattern: "/api/sessions/:sessionID", handler: ({ params }) => sessions.get(params.sessionID!) },
    { method: "DELETE", pattern: "/api/sessions/:sessionID", handler: async ({ params }) => { await sessions.remove(params.sessionID!); return { ok: true } } },
    { method: "PATCH", pattern: "/api/sessions/:sessionID", handler: ({ params, body }) => sessions.update(params.sessionID!, body) },
    { method: "POST", pattern: "/api/sessions/:sessionID/fork", handler: ({ params, body }) => sessions.fork(params.sessionID!, body.before) },
    { method: "POST", pattern: "/api/sessions/:sessionID/switch-agent", handler: ({ params, body }) => sessions.switchAgent(params.sessionID!, body.agent) },
    { method: "POST", pattern: "/api/sessions/:sessionID/switch-model", handler: ({ params, body }) => sessions.switchModel(params.sessionID!, body.model) },
    { method: "POST", pattern: "/api/sessions/:sessionID/move", handler: ({ params, body }) => sessions.move(params.sessionID!, body.directory, body.delivery) },
    { method: "POST", pattern: "/api/sessions/:sessionID/prompt", handler: ({ params, body }) => sessions.prompt(params.sessionID!, body) },
    { method: "POST", pattern: "/api/sessions/:sessionID/command", handler: ({ params, body }) => sessions.command(params.sessionID!, body.name, body.text) },
    { method: "POST", pattern: "/api/sessions/:sessionID/synthetic", handler: ({ params, body }) => sessions.synthetic(params.sessionID!, body.text, body.description) },
    { method: "POST", pattern: "/api/sessions/:sessionID/shell", handler: ({ params, body }) => sessions.shell(params.sessionID!, body.command) },
    { method: "POST", pattern: "/api/sessions/:sessionID/compact", handler: ({ params }) => sessions.compact(params.sessionID!) },
    { method: "POST", pattern: "/api/sessions/:sessionID/interrupt", handler: ({ params }) => sessions.interrupt(params.sessionID!).then(() => ({ ok: true })) },
    { method: "POST", pattern: "/api/sessions/:sessionID/background", handler: async ({ params }) => { await sessions.background(params.sessionID!); return { ok: true } } },
    { method: "POST", pattern: "/api/sessions/:sessionID/wait", handler: async ({ params }) => { await sessions.wait(params.sessionID!); return { ok: true } } },
    { method: "GET", pattern: "/api/sessions/:sessionID/messages", handler: ({ params, query }) => sessions.messages(params.sessionID!, { limit: num(query.get("limit")), order: (query.get("order") as never) ?? undefined, cursor: query.get("cursor") ?? undefined, type: query.get("type") ?? undefined }) },
    { method: "GET", pattern: "/api/sessions/:sessionID/messages/:messageID", handler: ({ params }) => sessions.message(params.sessionID!, params.messageID!) },
    { method: "GET", pattern: "/api/sessions/:sessionID/context", handler: ({ params }) => sessions.context(params.sessionID!) },
    { method: "GET", pattern: "/api/sessions/:sessionID/diff", handler: ({ params }) => sessions.diff(params.sessionID!) },
    { method: "GET", pattern: "/api/sessions/:sessionID/inbox", handler: ({ params }) => sessions.inbox(params.sessionID!) },
    { method: "DELETE", pattern: "/api/sessions/:sessionID/inbox/:inboxID", handler: async ({ params }) => { await sessions.cancelInbox(params.sessionID!, params.inboxID!); return { ok: true } } },
    { method: "PATCH", pattern: "/api/sessions/:sessionID/inbox/:inboxID", handler: async ({ params, body }) => { await sessions.updateInbox(params.sessionID!, params.inboxID!, body.delivery); return { ok: true } } },

    // --- Permisos (approval gate) ---
    { method: "GET", pattern: "/api/sessions/:sessionID/permissions", handler: ({ params }) => permissions.list(params.sessionID!) },
    { method: "GET", pattern: "/api/sessions/:sessionID/permissions/:requestID", handler: ({ params }) => permissions.get(params.sessionID!, params.requestID!) },
    { method: "POST", pattern: "/api/sessions/:sessionID/permissions/:requestID/reply", handler: async ({ params, body }) => { await permissions.reply(params.sessionID!, params.requestID!, body.decision, body.message); return { ok: true } } },
    { method: "POST", pattern: "/api/permissions", handler: ({ body }) => permissions.create(body) },
    { method: "GET", pattern: "/api/permissions/saved", handler: () => permissions.savedList() },
    { method: "PATCH", pattern: "/api/permissions/saved/:id", handler: ({ params, body }) => permissions.savedUpdate({ id: params.id!, ...body }) },
    { method: "DELETE", pattern: "/api/permissions/saved/:id", handler: async ({ params }) => { await permissions.savedRemove(params.id!); return { ok: true } } },

    // --- Formularios / elicitación ---
    { method: "GET", pattern: "/api/forms", handler: ({ query }) => forms.listGlobal(dir(query)) },
    { method: "GET", pattern: "/api/sessions/:sessionID/forms", handler: ({ params }) => forms.list(params.sessionID!) },
    { method: "POST", pattern: "/api/sessions/:sessionID/forms", handler: ({ params, body }) => forms.create(params.sessionID!, body) },
    { method: "GET", pattern: "/api/sessions/:sessionID/forms/:formID", handler: ({ params }) => forms.get(params.sessionID!, params.formID!) },
    { method: "POST", pattern: "/api/sessions/:sessionID/forms/:formID/reply", handler: async ({ params, body }) => { await forms.reply(params.sessionID!, params.formID!, body.answer); return { ok: true } } },
    { method: "POST", pattern: "/api/sessions/:sessionID/forms/:formID/cancel", handler: async ({ params }) => { await forms.cancel(params.sessionID!, params.formID!); return { ok: true } } },

    // --- Catálogos ---
    { method: "GET", pattern: "/api/agents", handler: ({ query }) => agents.list(dir(query)) },
    { method: "GET", pattern: "/api/agents/:agentID", handler: ({ params, query }) => agents.get(params.agentID!, dir(query)) },
    { method: "GET", pattern: "/api/skills", handler: ({ query }) => skills.list(dir(query)) },
    { method: "GET", pattern: "/api/skills/:skillID/file", handler: ({ params, query }) => skills.file(params.skillID!, query.get("path") ?? "SKILL.md", dir(query)) },
    { method: "GET", pattern: "/api/commands", handler: ({ query }) => commands.list(dir(query)) },
    { method: "GET", pattern: "/api/models", handler: ({ query }) => models.list(dir(query)) },
    { method: "GET", pattern: "/api/models/default", handler: ({ query }) => models.default(dir(query)) },
    { method: "GET", pattern: "/api/providers", handler: ({ query }) => providers.list(dir(query)) },
    { method: "GET", pattern: "/api/providers/:providerID", handler: ({ params, query }) => providers.get(params.providerID!, dir(query)) },
    { method: "GET", pattern: "/api/projects", handler: ({ query }) => projects.list(query.get("archived") === "true") },
    { method: "PATCH", pattern: "/api/projects/:projectID", handler: ({ params, body }) => projects.update(params.projectID!, body) },
    { method: "GET", pattern: "/api/config", handler: ({ query }) => opencodeConfig.get(dir(query)) },
    { method: "GET", pattern: "/api/config/shells", handler: () => opencodeConfig.shells() },
    { method: "POST", pattern: "/api/config/update", handler: ({ body }) => opencodeConfig.update(body) },
    { method: "GET", pattern: "/api/references", handler: ({ query }) => references.list(dir(query)) },

    // --- MCP ---
    { method: "GET", pattern: "/api/mcp", handler: ({ query }) => mcp.list(dir(query)) },
    { method: "GET", pattern: "/api/mcp/resources", handler: ({ query }) => mcp.resourceCatalog(dir(query)) },
    { method: "POST", pattern: "/api/mcp", handler: async ({ body }) => { await mcp.add(body.server, body.config, body.directory); return { ok: true } } },
    { method: "DELETE", pattern: "/api/mcp/:server", handler: async ({ params, query }) => { await mcp.remove(params.server!, dir(query)); return { ok: true } } },
    { method: "POST", pattern: "/api/mcp/:server/connect", handler: async ({ params, body }) => { await mcp.connect(params.server!, body.directory); return { ok: true } } },
    { method: "POST", pattern: "/api/mcp/:server/disconnect", handler: async ({ params, body }) => { await mcp.disconnect(params.server!, body.directory); return { ok: true } } },

    // --- Archivos ---
    { method: "GET", pattern: "/api/files/read", handler: ({ query }) => files.read(query.get("path") ?? "", dir(query)) },
    { method: "GET", pattern: "/api/files", handler: ({ query }) => files.list(query.get("path") ?? undefined, dir(query)) },
    { method: "GET", pattern: "/api/files/find", handler: ({ query }) => files.find(query.get("q") ?? "", dir(query), num(query.get("limit"))) },
    { method: "POST", pattern: "/api/files/write", handler: ({ body }) => files.write(body.path, body.base64, body.directory) },
    { method: "POST", pattern: "/api/files/watch", handler: async ({ body }) => { await files.watch(body.path, body.directory); return { ok: true } } },
    { method: "POST", pattern: "/api/files/unwatch", handler: async ({ body }) => { await files.unwatch(body.path, body.directory); return { ok: true } } },

    // --- Worktrees / websearch / generate ---
    { method: "GET", pattern: "/api/worktrees", handler: ({ query }) => worktrees.list(query.get("projectID") ?? "") },
    { method: "POST", pattern: "/api/worktrees", handler: ({ body }) => worktrees.create(body.projectID, body) },
    { method: "POST", pattern: "/api/worktrees/remove", handler: async ({ body }) => { await worktrees.remove(body.projectID, body.directory, body.force); return { ok: true } } },
    { method: "POST", pattern: "/api/worktrees/refresh", handler: async ({ body }) => { await worktrees.refresh(body.projectID); return { ok: true } } },
    { method: "GET", pattern: "/api/websearch/providers", handler: ({ query }) => websearch.providers(dir(query)) },
    { method: "POST", pattern: "/api/websearch", handler: ({ body }) => websearch.query(body.query, body.directory, body.providerID) },
    { method: "POST", pattern: "/api/generate/text", handler: ({ body }) => generate.text(body.prompt, body.model) },
    { method: "POST", pattern: "/api/generate/image", handler: ({ body }) => generate.image(body.prompt, body.model) },
    { method: "POST", pattern: "/api/generate/video", handler: ({ body }) => generate.videoCreate(body.prompt, body.model) },
    { method: "GET", pattern: "/api/generate/video/:id", handler: ({ params }) => generate.videoGet(params.id!) },
    { method: "POST", pattern: "/api/generate/decisions", handler: ({ body }) => generate.decisions(body) },
  ]
}
