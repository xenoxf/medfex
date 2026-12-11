import type { PromotionInput, WebsiteMode } from "../../types/promotion.js"
import { primaryLinkOf } from "./promotionTarget.js"

const NO_WEB_PATTERNS: RegExp[] = [
  /\bno\s+(crees|crear|hagas|hacer|generes|generar|publices|publicar|quiero|necesito|molestes con)\b[^.\n]{0,60}\b(sitio web|p[aá]gina web|web nueva|una web|la web|landing|netlify|vercel|wix)\b/i,
  /\bsin\s+(crear|hacer|generar|publicar|una?\s*)?(sitio web|p[aá]gina web|web nueva|landing)\b/i,
  /\b(?:do\s+not|don'?t|not|never)\s+(create|make|build|generate|publish)\b[^.\n]{0,60}\b(website|web ?site|landing|netlify|vercel|wix)\b/i,
  /\bwithout\s+(creating|a|an|any)?\s*(website|web ?site|landing)\b/i,
  /\bno\s+quiero\s+(web|landing|sitio|p[aá]gina)\b/i,
  /\bsin\b[^.\n]{0,30}\b(landing|sitio web|p[aá]gina web|web)\b/i,
  /\bwithout\b[^.\n]{0,30}\b(landing|website|web ?site)\b/i,
  /\bdon'?t\s+(create|want|need)\b[^.\n]{0,60}\b(website|web ?site|landing)\b/i,
]

const EXISTING_WEB_PATTERNS: RegExp[] = [
  /\bya\s+tengo\s+(una?\s*)?(web|sitio|p[aá]gina)\b/i,
  /\btengo\s+(mi\s+)?(propia\s+)?web\b/i,
  /\busa\s+(mi|esta|la)\s+(web|sitio|p[aá]gina|url|enlace)\b/i,
  /\bmi\s+(web|sitio)\s+ya\b/i,
  /\balready\s+have\s+(a\s*)?(website|web ?site)\b/i,
  /\buse\s+(my|this|the)\s+(website|url|link)\b/i,
]

const CREATE_WEB_PATTERNS: RegExp[] = [
  /\b(crea|crear|cread|haz|hazme|genera|generar|publica|publicar|monta|levanta|build|create|generate|publish|deploy)\b[^.\n]{0,40}\b(landing|sitio web|p[aá]gina web|una web)\b/i,
  /\bcr[ée]a\w*\b[^.\n]{0,40}\b(landing|sitio web|p[aá]gina web|una web)\b/i,
  /\b(quiero|necesito|me hace falta)\s+(una?\s*)?(web|landing|sitio web|p[aá]gina web)\b/i,
  /\b(need|want)\s+(a\s*)?(website|web ?site|landing)\b/i,
]

export function detectWebsiteMode(text: string | undefined): WebsiteMode | undefined {
  if (!text?.trim()) return undefined
  if (NO_WEB_PATTERNS.some((pattern) => pattern.test(text))) return "none"
  if (EXISTING_WEB_PATTERNS.some((pattern) => pattern.test(text))) return "existing"
  if (CREATE_WEB_PATTERNS.some((pattern) => pattern.test(text))) return "create"
  return undefined
}

export function resolveWebsiteMode(input: PromotionInput): WebsiteMode {
  if (!input) return "none"
  if (input.websiteMode) return input.websiteMode
  const detected = detectWebsiteMode(input.prompt)
  if (detected) return detected
  if (primaryLinkOf(input)) return "existing"
  return "none"
}

export function websiteModeInstruction(mode: WebsiteMode): string {
  if (mode === "create") {
    return "PÁGINA WEB: la persona SÍ pidió crear una página para lo que promociona. Puedes generar la landing (skill landing-and-connectors) y publicarla en la plataforma que elija el brief; solo en este caso tiene sentido pedirle sesión en Netlify/Vercel/Wix con el bloque medfex-login."
  }
  if (mode === "existing") {
    return "PÁGINA WEB: lo que se promociona YA tiene enlace principal (web, tienda, perfil, portfolio o repo del brief). Úsalo tal cual como enlace de los posts. NO crees otra web ni landing nueva, NO pidas sesión en Netlify/Vercel/Wix y no menciones crear un sitio salvo que la persona lo pida expresamente en el chat."
  }
  return "PÁGINA WEB: la persona NO quiere que le crees un sitio web nuevo. Está prohibido generar/publicar ninguna landing y prohibido pedir sesión en Netlify/Vercel/Wix para alojarla. Usa el enlace principal del brief (web, tienda, perfil, portfolio o repo); si no hay ninguno, promociona con el canal y registra en RESUMEN.md que no hay URL pública porque la persona no quiere web nueva. No vuelvas a proponer crear una web."
}

export function isValidWebsiteMode(value: unknown): value is WebsiteMode {
  return value === "none" || value === "create" || value === "existing"
}
