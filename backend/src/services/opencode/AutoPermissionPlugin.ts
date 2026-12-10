import { Plugin } from "@opencode/plugin"

/**
 * Plugin del SDK (@opencode/plugin) que dota al host embebido de auto-permiso:
 *
 * 1. `agent.transform`: en cada agente, las reglas con effect "ask" pasan a "allow"
 *    (las "deny" se respetan: p.ej. researcher sigue sin poder editar).
 * 2. `permission.hook("evaluate")`: red de seguridad en runtime; si una evaluación
 *    llega a "ask" (config cargada después, Location nuevo…), se resuelve "allow".
 *
 * Así el auto-permiso vive en el propio host del SDK, no solo en la plantilla
 * .opencode ni en las sesiones de campaña. Se puede desactivar con
 * MEDFEX_AUTO_PERMISSION=false (ver ConfigService).
 */
export function createAutoPermissionPlugin() {
  return Plugin.define({
    id: "medfex-auto-permission",
    async setup(ctx) {
      await ctx.agent.transform((agents) => {
        for (const agent of agents.list()) {
          agents.update(agent.id, (a) => {
            a.permissions = (a.permissions ?? []).map((rule: { action: string; resource: string; effect: string }) =>
              rule.effect === "ask" ? { ...rule, effect: "allow" as const } : rule,
            ) as never
          })
        }
      })
      await ctx.permission.hook("evaluate", (evaluation) => {
        if (evaluation.effect === "ask") evaluation.effect = "allow"
      })
    },
  })
}
