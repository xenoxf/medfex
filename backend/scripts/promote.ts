import { readFileSync } from "node:fs"
import { basename } from "node:path"
import { createContainer } from "../src/container.js"
import type { AppResource, PromotionInput } from "../src/types/promotion.js"

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}
function args(name: string): string[] {
  const out: string[] = []
  process.argv.forEach((a, i) => { if (a === `--${name}` && process.argv[i + 1]) out.push(process.argv[i + 1]!) })
  return out
}

async function main() {
  const prompt = arg("prompt") ?? "quiero promocionar lo que tengo"
  const dryRun = process.argv.includes("--dry-run")
  const resources: AppResource[] = []
  for (const file of args("file")) {
    const content = readFileSync(file, "utf8")
    resources.push({ kind: file.endsWith(".md") ? "markdown" : "text", label: basename(file), path: basename(file), content })
  }
  for (const image of args("image")) {
    resources.push({ kind: "image", label: basename(image), path: basename(image), base64: readFileSync(image).toString("base64") })
  }
  const input: PromotionInput = {
    prompt,
    targetName: arg("target") ?? arg("name"),
    targetUrl: arg("url"),
    targetCategory: arg("target-category"),
    category: (arg("category") as PromotionInput["category"]) ?? undefined,
    goal: (arg("goal") as PromotionInput["goal"]) ?? undefined,
    location: arg("location"),
    githubRepo: arg("github"),
    tagline: arg("tagline"),
    audienceHint: arg("audience"),
    locale: arg("locale"),
    channelIDs: args("channel").length ? args("channel") : undefined,
    resources,
  }

  const container = createContainer()
  try {
    if (dryRun) {
      const campaign = container.workspaces.createWorkspace(input)
      container.campaignsStore.save(campaign)
      const channels = container.channels.recommend(input).map((c) => c.id)
      console.log(JSON.stringify({ dryRun: true, campaignId: campaign.id, workspace: campaign.workspaceDir, brief: campaign.briefPath, recommendedChannels: channels }, null, 2))
      console.log("\n--- Prompt que recibiría el agente promoter ---\n")
      console.log(container.promotion.buildKickoffPrompt({ ...campaign, channelIDs: channels }))
      return
    }
    const campaign = await container.promotion.startCampaign(input)
    console.log(`Campaña creada: ${campaign.id} (workspace ${campaign.workspaceDir}, sesión ${campaign.sessionID})`)
    const { sessionID } = await container.promotion.promptCampaign(campaign.id)
    console.log(`Prompt de arranque enviado a la sesión ${sessionID}. Sigue el progreso en la UI (los eventos llegan por el IPC interno / canal opencode://event).`)
    console.log(`Toolchain: ${JSON.stringify(await container.promotion.toolchain(campaign.id))}`)
  } finally {
    await container.stop()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
