import type { ChannelKind, PromotionChannel, PromotionInput } from "../../types/promotion.js"

/**
 * Catálogo curado de canales donde promocionar una app.
 * automation indica el camino técnico; automation ≠ permiso: TODO alta/baja
 * pública pasa por ApprovalGateService (aprobación humana por borrador).
 * riskLevel alto = la comunidad detecta y penaliza el autoposting/spam:
 * ahí el agente prepara el borrador y una persona lo publica (o lo asiste).
 */
const CHANNELS: PromotionChannel[] = [
  { id: "product-hunt", name: "Product Hunt", url: "https://www.producthunt.com", kind: "launch", automation: "browser", needsAccount: true, riskLevel: "medium", bestFor: ["saas", "app", "launch", "indie"], rulesUrl: "https://www.producthunt.com/launch", notes: "Lanzamiento clásico: galería, tagline <60 chars, primer comentario del maker contando la historia. Programar para martes-jueves 00:01 PT." },
  { id: "hacker-news", name: "Hacker News (Show HN)", url: "https://news.ycombinator.com/showhn", kind: "community", automation: "browser", needsAccount: true, riskLevel: "high", bestFor: ["devtools", "open-source", "github", "tech"], rulesUrl: "https://news.ycombinator.com/showhn.html", notes: "Show HN exige URL funcional y título honesto 'Show HN: X'. Cero marketing: la comunidad técnica lo destruye. Ideal devtools/OSS." },
  { id: "indie-hackers", name: "Indie Hackers", url: "https://www.indiehackers.com", kind: "community", automation: "browser", needsAccount: true, riskLevel: "medium", bestFor: ["indie", "saas", "bootstrapped"], notes: "Posts de progreso diario/semanal con números reales. Funciona el build-in-public, no el anuncio." },
  { id: "reddit-sideproject", name: "Reddit (r/SideProject, r/alphaandbeta…)", url: "https://www.reddit.com/r/SideProject", kind: "community", automation: "browser", needsAccount: true, riskLevel: "high", bestFor: ["app", "indie", "consumer"], notes: "Cada subreddit tiene reglas propias y antibot. Aportar valor primero, link después. Nunca el mismo texto en varios subs el mismo día." },
  { id: "devto", name: "DEV.to (DEV Community)", url: "https://dev.to", kind: "community", automation: "api", needsAccount: true, riskLevel: "low", bestFor: ["devtools", "tutorial", "open-source"], notes: "Artículo técnico con el 'cómo lo construí' + demo. Tiene API (Forem) con token del usuario." },
  { id: "hashnode", name: "Hashnode", url: "https://hashnode.com", kind: "community", automation: "browser", needsAccount: true, riskLevel: "low", bestFor: ["devtools", "blog", "tutorial"], notes: "Blog técnico indexable; buen SEO junto al artículo de dev.to (variar texto)." },
  { id: "betalist", name: "BetaList", url: "https://betalist.com", kind: "launch", automation: "browser", needsAccount: true, riskLevel: "low", bestFor: ["saas", "startup", "waitlist"], notes: "Waitlist/early access: tagline + captura + email capture. Puede ser de pago." },
  { id: "alternativeto", name: "AlternativeTo", url: "https://alternativeto.net", kind: "directory", automation: "browser", needsAccount: true, riskLevel: "low", bestFor: ["app", "saas", "desktop", "mobile"], notes: "Alta como alternativa a productos conocidos: 'X, pero…'. Dura años y trae tráfico evergreen." },
  { id: "microlaunch", name: "MicroLaunch", url: "https://microlaunch.com", kind: "launch", automation: "browser", needsAccount: true, riskLevel: "low", bestFor: ["indie", "saas", "app"], notes: "Launch mensual para productos indie pequeños. Moderado y curado." },
  { id: "uneed", name: "Uneed", url: "https://www.uneed.best", kind: "launch", automation: "browser", needsAccount: false, riskLevel: "low", bestFor: ["indie", "tools"], notes: "Directorio+launch diario para makers." },
  { id: "peerlist", name: "Peerlist Launchpad", url: "https://peerlist.io", kind: "launch", automation: "browser", needsAccount: true, riskLevel: "medium", bestFor: ["devtools", "portfolio", "indie"], notes: "Audiencia tech/profesional; buen perfil del maker + proyecto." },
  { id: "fazier", name: "Fazier", url: "https://fazier.com", kind: "launch", automation: "browser", needsAccount: true, riskLevel: "low", bestFor: ["indie", "saas"], notes: "Launch semanal tipo Product Hunt, más pequeño, submission rápida (gratis con cola)." },
  { id: "openhunts", name: "OpenHunts", url: "https://openhunts.com", kind: "launch", automation: "browser", needsAccount: true, riskLevel: "low", bestFor: ["oss", "indie", "app"], notes: "Launch abierto con votos; buen primer test barato." },
  { id: "futurepedia", name: "Futurepedia", url: "https://www.futurepedia.io", kind: "directory", automation: "browser", needsAccount: true, riskLevel: "low", bestFor: ["ai", "tools"], rulesUrl: "https://www.futurepedia.io/submit", notes: "Directorio de herramientas IA. Submit con categoría + logo + descripción corta. Algunos planes de pago." },
  { id: "theresanaiforthat", name: "There's An AI For That", url: "https://theresanaiforthat.com", kind: "directory", automation: "browser", needsAccount: true, riskLevel: "low", bestFor: ["ai", "app"], notes: "Directorio IA muy visitado; alta con tags precisas." },
  { id: "producthunt-alternatives", name: "AlternativeTo + directorios SaaS", url: "https://alternativeto.net", kind: "directory", automation: "manual", needsAccount: true, riskLevel: "low", bestFor: ["saas"], notes: "Saasify/G2/Capterra según categoría: fichas evergreen, revisar a mano si piden verificación." },
  { id: "x-twitter", name: "X (Twitter)", url: "https://x.com", kind: "social", automation: "browser", needsAccount: true, riskLevel: "high", bestFor: ["indie", "build-in-public"], notes: "Hilo build-in-public, no anuncio frío. Ritmo humano, nada de copiar/pegar el mismo post." },
  { id: "linkedin", name: "LinkedIn", url: "https://www.linkedin.com", kind: "social", automation: "browser", needsAccount: true, riskLevel: "medium", bestFor: ["b2b", "saas", "devtools"], notes: "Post del founder con problema/solución y demo en video corto. Nada de pitch corporativo." },
  { id: "youtube-shorts", name: "YouTube (demo corta)", url: "https://www.youtube.com", kind: "social", automation: "manual", needsAccount: true, riskLevel: "low", bestFor: ["consumer", "app", "mobile"], notes: "Demo de 30-60s generada con pantalla (Computer Use puede grabar el flujo, la subida es manual)." },
]

export class ChannelCatalogService {
  list(kind?: ChannelKind): PromotionChannel[] {
    return kind ? CHANNELS.filter((c) => c.kind === kind) : [...CHANNELS]
  }

  get(id: string): PromotionChannel | undefined {
    return CHANNELS.find((c) => c.id === id)
  }

  /**
   * Recomendación heurística (sin modelo): puntúa por coincidencias entre las
   * pistas del usuario (prompt+audiencia+tagline) y los tags `bestFor` del canal.
   * El agente puede refinarla investigando en la web; esto es el punto de partida.
   */
  recommend(input: PromotionInput, limit = 6): Array<PromotionChannel & { score: number }> {
    const haystack = [input.prompt, input.audienceHint ?? "", input.tagline ?? "", input.appName ?? "", ...(input.constraints ?? [])].join(" ").toLowerCase()
    const scored = CHANNELS.map((c) => {
      let score = c.riskLevel === "high" ? 1 : 3 // preferir canales seguros por defecto
      for (const tag of c.bestFor) if (haystack.includes(tag.toLowerCase())) score += 3
      if (/github|open.?source|oss|devtool|developer|código|codigo/.test(haystack) && c.id === "hacker-news") score += 4
      if (/ai|ia|gpt|llm/.test(haystack) && (c.id === "futurepedia" || c.id === "theresanaiforthat")) score += 4
      if (input.channelIDs?.includes(c.id)) score += 10
      return { ...c, score }
    })
    return scored.sort((a, b) => b.score - a.score).slice(0, limit)
  }
}
