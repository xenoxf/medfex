import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { AssetTask } from "../../types/promotion.js"
import type { CampaignStore } from "./CampaignStore.js"

/**
 * Pipeline de assets por canal: para cada canal elegido lista qué piezas hacen
 * falta (logo, galería, OG, video…), las marca como existentes si están en
 * resources/ y, si no, la acción a ejecutar (generate/capture/record).
 * El agente crea lo que falta (generación de imagen/video de su modelo,
 * capturas reales con navegador/Computer Use) y este plan se regenera al vuelo.
 */
const SPECS: Record<string, Array<{ kind: AssetTask["kind"]; spec: string; action: AssetTask["action"]; match: RegExp }>> = {
  "product-hunt": [
    { kind: "gallery", spec: "3-5 imágenes 2400x1800 (4:3), primera = resultado en uso. Verificar medidas en vivo en PH.", action: "capture", match: /gallery|shot|screenshot|captura|ph-/i },
    { kind: "logo", spec: "Logo cuadrado del producto", action: "generate", match: /logo/i },
    { kind: "video", spec: "Demo/GIF 30-60s si existe (opcional)", action: "record", match: /demo|video|gif/i },
  ],
  "devhunt": [
    { kind: "gallery", spec: "Captura principal del producto en uso", action: "capture", match: /shot|screenshot|captura/i },
    { kind: "logo", spec: "Logo cuadrado", action: "generate", match: /logo/i },
  ],
  "youtube-shorts": [
    { kind: "video", spec: "Video vertical 9:16 de 30-60s mostrando el flujo clave", action: "record", match: /video|demo|short/i },
  ],
}
const DEFAULT_SPECS: AssetPipelineService["specsFor"] extends never ? never : Array<{ kind: AssetTask["kind"]; spec: string; action: AssetTask["action"]; match: RegExp }> = [
  { kind: "og-image", spec: "Imagen OG 1200x630 para compartir el link", action: "generate", match: /og|cover|banner/i },
  { kind: "screenshot", spec: "Captura real del producto en uso", action: "capture", match: /shot|screenshot|captura|screen/i },
  { kind: "logo", spec: "Logo cuadrado del producto", action: "generate", match: /logo/i },
]

export class AssetPipelineService {
  constructor(private readonly campaigns: CampaignStore) {}

  specsFor(channelID: string) {
    return SPECS[channelID] ?? DEFAULT_SPECS
  }

  /** Archivos disponibles en resources/ (+ landing/) de la campaña. */
  available(campaignID: string): string[] {
    const campaign = this.campaigns.get(campaignID)
    const files: string[] = []
    for (const sub of ["resources", "landing"]) {
      const dir = join(campaign.workspaceDir, sub)
      if (existsSync(dir)) files.push(...readdirSync(dir).filter((f) => f !== "index.html" && f !== "landing.json"))
    }
    return files
  }

  plan(campaignID: string): { tasks: AssetTask[]; available: string[]; missing: number } {
    const campaign = this.campaigns.get(campaignID)
    const available = this.available(campaignID)
    const tasks: AssetTask[] = []
    for (const channelID of campaign.channelIDs) {
      for (const spec of this.specsFor(channelID)) {
        const found = available.find((f) => spec.match.test(f))
        tasks.push(found
          ? { channelID, kind: spec.kind, spec: spec.spec, action: "existing", path: found }
          : { channelID, kind: spec.kind, spec: spec.spec, action: spec.action })
      }
    }
    const assetsDir = join(campaign.workspaceDir, "assets")
    mkdirSync(assetsDir, { recursive: true })
    writeFileSync(join(assetsDir, "manifest.json"), JSON.stringify({ generatedAt: Date.now(), available, tasks }, null, 2), "utf8")
    return { tasks, available, missing: tasks.filter((t) => t.action !== "existing").length }
  }
}
