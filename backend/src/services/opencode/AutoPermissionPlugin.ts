import { Plugin } from "@opencode/plugin"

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
