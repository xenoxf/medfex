import type { PromotionCategory, PromotionGoal, PromotionInput } from "../../types/promotion.js"

export const PROMOTION_CATEGORIES: PromotionCategory[] = ["technology", "business", "product-for-sale", "freelance", "professional-services", "education", "creators", "real-estate", "employment", "events", "custom"]

export const PROMOTION_GOALS: PromotionGoal[] = ["customers", "sales", "clients", "freelance-contracts", "employment", "leads", "traffic", "audience", "awareness", "signups", "launch", "partners", "investors", "subscribers", "local-visibility", "reputation", "bookings", "visibility", "collaborators", "custom"]

export function isPromotionCategory(value: unknown): value is PromotionCategory {
  return typeof value === "string" && (PROMOTION_CATEGORIES as string[]).includes(value)
}

export function isPromotionGoal(value: unknown): value is PromotionGoal {
  return typeof value === "string" && (PROMOTION_GOALS as string[]).includes(value)
}

export function targetNameOf(input: { targetName?: string; appName?: string }): string | undefined {
  return input.targetName?.trim() || input.appName?.trim() || undefined
}

export function targetUrlOf(input: { targetUrl?: string; appUrl?: string }): string | undefined {
  return input.targetUrl?.trim() || input.appUrl?.trim() || undefined
}

export function primaryLinkOf(input: PromotionInput): string | undefined {
  return targetUrlOf(input) ?? input.githubRepo?.trim() ?? undefined
}

export function targetKeyOf(input: { targetUrl?: string; targetName?: string; appUrl?: string; appName?: string }): string {
  return (targetUrlOf(input) ?? targetNameOf(input) ?? "item").toLowerCase().replace(/^https?:\/\//, "").replace(/\/$/, "")
}

export function targetHaystackOf(input: PromotionInput): string {
  return [
    input.prompt ?? "",
    input.targetName ?? "",
    input.appName ?? "",
    input.tagline ?? "",
    input.audienceHint ?? "",
    input.targetCategory ?? "",
    input.category ?? "",
    input.goal ?? "",
    input.objective ?? "",
    input.location ?? "",
    ...(input.services ?? []),
    ...(input.skills ?? []),
    input.availability ?? "",
    input.priceInfo ?? "",
    ...(input.constraints ?? []),
  ].join(" ").toLowerCase()
}

export function hasTerm(text: string, term: string): boolean {
  const escaped = term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  return new RegExp(`(?<![a-z0-9áéíóúñü])${escaped}(?![a-z0-9áéíóúñü])`).test(text)
}

export function hasAnyTerm(text: string, terms: string[]): boolean {
  return terms.some((term) => hasTerm(text, term))
}

const EVENT_TERMS = ["evento", "event", "meetup", "conferencia", "conference", "hackathon", "webinar", "fundraiser", "recaudación", "congreso", "summit", "festival"]
const REAL_ESTATE_TERMS = ["inmobiliaria", "real estate", "bienes raíces", "bienes raices", "propiedades", "property", "properties", "alquiler de propiedades", "agente inmobiliario", "realtor", "pisos en venta", "apartamentos en venta", "apartamento en venta", "casa en venta", "vendo casa"]
const FREELANCE_CONTRACT_TERMS = ["freelance contracts", "contratos freelance", "freelance work", "trabajo freelance", "remote freelance"]
const EMPLOYMENT_TERMS = ["busco trabajo", "looking for a job", "looking for work", "find a job", "find employment", "job opening", "job openings", "estamos contratando", "we are hiring", "vacante", "vacantes", "oportunidad laboral", "internship", "pasantía", "pasantias", "prácticas laborales", "remote job", "empleo remoto", "job board"]
const EDUCATION_TERMS = ["curso", "cursos", "course", "courses", "online course", "curso online", "tutoring", "tutorías", "clases particulares", "private lessons", "academy", "academia", "escuela online", "training program", "programa de formación", "workshop", "taller", "talleres", "mentorship", "mentoría", "mentoring", "certificación", "certification", "study materials", "material de estudio"]
const CREATOR_TERMS = ["youtube", "tiktok", "tik tok", "instagram", "podcast", "streamer", "streaming", "newsletter", "content creator", "creador de contenido", "creadora de contenido", "artista", "músico", "musico", "musician", "canal de youtube", "youtube channel", "mi canal", "my channel", "photography portfolio", "portfolio de fotografía", "portfolio de fotografia", "photographer", "fotógrafo", "fotografa", "fotógrafa", "videographer", "videógrafo"]
const FREELANCE_TERMS = ["freelance", "freelancer", "autónomo", "autónoma", "autonomo", "busco clientes", "looking for clients", "find clients", "get clients", "conseguir clientes como", "mis servicios como profesional", "trabajo como freelance", "soy programador freelance", "soy diseñador freelance", "soy desarrollador freelance"]
const SERVICE_TERMS = ["servicios de", "ofrezco servicios", "servicios profesionales", "professional services", "development services", "servicios de desarrollo", "web development services", "servicios de diseño", "design services", "servicios de marketing", "marketing services", "seo services", "servicios de seo", "consulting services", "servicios de consultoría", "limpieza", "cleaning service", "cleaning business", "repair service", "reparación de computadoras", "computer repair", "soporte técnico", "it support", "servicios de fotografía", "photography services", "servicios legales", "legal services", "servicios contables", "accounting services", "mudanzas", "moving service", "delivery service", "servicios de entrega", "ofrezco", "i offer"]
const PRODUCT_TERMS = ["quiero vender", "venta de", "en venta", "for sale", "handmade", "artesanal", "hecho a mano", "hecha a mano", "artesanía", "artesanias", "bisutería", "bisuteria", "tienda de ropa", "tienda de electrónica", "tienda de electronica", "electronics store", "clothing brand", "marca de ropa", "ropa artesanal", "fashion brand", "online store", "tienda online", "e-commerce", "ecommerce", "mi tienda", "my store", "my shop", "productos hechos a mano", "digital downloads", "descargas digitales", "plantillas", "templates"]
const BUSINESS_TERMS = ["restaurante", "restaurant", "cafetería", "cafeteria", "café", "cafe", "hotel", "alojamiento", "tienda física", "tienda fisica", "physical shop", "negocio local", "local business", "establecimiento", "franquicia", "franchise", "agencia", "agency", "empresa", "business", "negocio", "local", "shop", "store", "tienda"]
const TECHNOLOGY_TERMS = ["app", "aplicación", "aplicacion", "saas", "software", "api", "plugin", "extensión", "browser extension", "web platform", "plataforma web", "open-source", "open source", "código abierto", "codigo abierto", "devtool", "devtools", "herramienta de ia", "ai tool", "herramienta para developers", "herramienta", "tool", "developers", "desarrolladores", "developer tool", "developer tools", "landing page", "website", "sitio web", "mi web", "plataforma", "platform", "startup"]
const SALES_TERMS = ["vender", "sell", "selling", "ventas", "sales", "for sale", "en venta", "comprar mi", "buy my", "tienda online", "online store"]
const CLIENT_TERMS = ["busco clientes", "looking for clients", "find clients", "get clients", "conseguir clientes", "más clientes", "mas clientes", "more customers", "get customers", "clientes", "customers"]
const BOOKING_TERMS = ["reservas", "bookings", "booking", "reservar", "book now", "book a table", "appointments", "agendar", "hacer una reserva"]
const AUDIENCE_TERMS = ["seguidores", "followers", "grow my channel", "grow my audience", "crecer mi canal", "crecer en redes", "audiencia en redes", "social media audience", "más seguidores", "mas seguidores", "subscribers", "suscriptores"]
const SIGNUP_TERMS = ["signups", "sign-up", "registros", "usuarios", "users", "downloads", "descargas", "waitlist", "lista de espera", "early access"]
const LEAD_TERMS = ["leads", "captar clientes", "prospectos", "potential clients", "clientes potenciales"]
const TRAFFIC_TERMS = ["traffic", "tráfico", "trafico", "visits", "visitas a mi web", "website traffic"]
const INVESTOR_TERMS = ["inversores", "investors", "inversión", "investment", "funding", "levantar capital", "raise capital"]
const PARTNER_TERMS = ["socios", "partners", "business partners", "colaboradores", "collaborators", "aliados estratégicos"]

const TAG_RULES: Array<{ terms: string[]; tags: string[] }> = [
  { terms: ["restaurante", "restaurant", "cafetería", "cafeteria", "comida", "food"], tags: ["restaurant", "restaurante", "local", "food", "comida"] },
  { terms: ["youtube", "tiktok", "podcast", "instagram", "streamer", "canal"], tags: ["youtube", "creator", "video", "content", "canal", "streaming"] },
  { terms: ["programador", "programmer", "desarrollador", "developer"], tags: ["developer", "programmer", "desarrollador", "programador", "freelance", "software"] },
  { terms: ["diseñador", "diseñadora", "designer", "diseño", "design"], tags: ["design", "designer", "diseñador", "portfolio", "freelance"] },
  { terms: ["fotógrafo", "fotógrafa", "photographer", "fotografía", "photography"], tags: ["photography", "photographer", "fotografía", "portfolio"] },
  { terms: ["ropa", "clothing", "fashion", "moda", "vestido", "calzado"], tags: ["clothing", "fashion", "ropa", "moda", "handmade"] },
  { terms: ["artesanal", "handmade", "hecho a mano"], tags: ["handmade", "artesanal", "etsy", "artisan"] },
  { terms: ["curso", "course", "tutoring", "clases", "academia", "academy"], tags: ["course", "curso", "education", "tutoring", "online course"] },
  { terms: ["inmobiliaria", "real estate", "propiedad", "alquiler", "property"], tags: ["real estate", "property", "inmobiliaria", "alquiler", "rent"] },
  { terms: ["limpieza", "cleaning"], tags: ["cleaning", "limpieza", "local", "services", "local business"] },
  { terms: ["desarrollo web", "web development", "desarrollo de software", "software development"], tags: ["web development", "desarrollo web", "desarrollo web services", "developer", "services", "website"] },
  { terms: ["marketing", "seo", "publicidad", "advertising"], tags: ["marketing", "seo", "social media", "advertising"] },
  { terms: ["electronica", "electrónica", "electronics", "computadoras", "accesorios"], tags: ["electronics", "hardware", "tienda", "store"] },
  { terms: ["muebles", "furniture"], tags: ["furniture", "home", "muebles"] },
  { terms: ["belleza", "beauty", "cosmética", "maquillaje"], tags: ["beauty", "personal care", "belleza"] },
  { terms: ["libro", "ebook", "e-book", "guía", "guia"], tags: ["ebook", "book", "libro", "digital"] },
  { terms: ["empleo", "trabajo remoto", "remote work"], tags: ["remote work", "empleo", "jobs"] },
]

export interface PromotionProfile {
  category: PromotionCategory
  goal: PromotionGoal
  tags: string[]
}

function defaultGoalForCategory(category: PromotionCategory): PromotionGoal {
  if (category === "technology") return "signups"
  if (category === "product-for-sale") return "sales"
  if (category === "freelance") return "clients"
  if (category === "professional-services") return "clients"
  if (category === "business") return "customers"
  if (category === "education") return "signups"
  if (category === "creators") return "audience"
  if (category === "real-estate") return "leads"
  if (category === "employment") return "employment"
  if (category === "events") return "visibility"
  return "visibility"
}

function detectCategory(text: string): PromotionCategory {
  if (hasAnyTerm(text, EVENT_TERMS)) return "events"
  if (hasAnyTerm(text, REAL_ESTATE_TERMS)) return "real-estate"
  if (hasAnyTerm(text, FREELANCE_CONTRACT_TERMS) || hasAnyTerm(text, FREELANCE_TERMS)) return "freelance"
  if (hasAnyTerm(text, EMPLOYMENT_TERMS)) return "employment"
  if (hasAnyTerm(text, EDUCATION_TERMS)) return "education"
  if (hasAnyTerm(text, CREATOR_TERMS) || (hasTerm(text, "canal") && hasAnyTerm(text, ["youtube", "tiktok", "instagram", "podcast"]))) return "creators"
  if (hasAnyTerm(text, SERVICE_TERMS)) return "professional-services"
  if (hasAnyTerm(text, PRODUCT_TERMS)) return "product-for-sale"
  if (hasAnyTerm(text, BUSINESS_TERMS)) return "business"
  if (hasAnyTerm(text, TECHNOLOGY_TERMS)) return "technology"
  return "custom"
}

function detectGoal(text: string, category: PromotionCategory): PromotionGoal {
  if (hasAnyTerm(text, FREELANCE_CONTRACT_TERMS)) return "freelance-contracts"
  if (hasAnyTerm(text, EMPLOYMENT_TERMS)) return "employment"
  if (hasAnyTerm(text, BOOKING_TERMS)) return "bookings"
  if (hasAnyTerm(text, INVESTOR_TERMS)) return "investors"
  if (hasAnyTerm(text, PARTNER_TERMS)) return "partners"
  if (hasAnyTerm(text, SALES_TERMS)) return "sales"
  if (hasAnyTerm(text, CLIENT_TERMS)) return "clients"
  if (hasAnyTerm(text, LEAD_TERMS)) return "leads"
  if (hasAnyTerm(text, AUDIENCE_TERMS)) return "audience"
  if (hasAnyTerm(text, SIGNUP_TERMS)) return "signups"
  if (hasAnyTerm(text, TRAFFIC_TERMS)) return "traffic"
  if (hasAnyTerm(text, ["launch", "lanzamiento", "opening soon", "apertura"]) && category !== "business") return "launch"
  if (hasAnyTerm(text, ["visibilidad", "visibility", "dar a conocer", "brand awareness", "conocido"])) return "visibility"
  if (hasAnyTerm(text, ["reputación", "reputacion", "reseñas", "resenas", "reviews"])) return "reputation"
  return defaultGoalForCategory(category)
}

export function classifyPromotion(input: PromotionInput): PromotionProfile {
  const text = targetHaystackOf(input)
  const category = isPromotionCategory(input.category) ? input.category : detectCategory(text)
  const goal = isPromotionGoal(input.goal) ? input.goal : detectGoal(text, category)
  const tags = new Set<string>()
  for (const rule of TAG_RULES) {
    if (hasAnyTerm(text, rule.terms)) for (const tag of rule.tags) tags.add(tag)
  }
  for (const item of [...(input.services ?? []), ...(input.skills ?? [])]) {
    const normalized = item.trim().toLowerCase()
    if (normalized) tags.add(normalized)
  }
  if (category === "freelance") tags.add("freelance")
  if (category === "business") tags.add("local")
  if (category === "technology") tags.add("software")
  return { category, goal, tags: [...tags] }
}

export const CATEGORY_LABELS_ES: Record<PromotionCategory, string> = {
  technology: "tecnología y productos digitales",
  business: "negocio o empresa",
  "product-for-sale": "producto a la venta",
  freelance: "perfil o servicios freelance",
  "professional-services": "servicios profesionales",
  education: "educación y formación",
  creators: "creador o medio",
  "real-estate": "inmuebles",
  employment: "empleo u oportunidad laboral",
  events: "evento o iniciativa",
  custom: "oferta a medida (no encaja en una categoría conocida: trátala tal cual, sin forzarla a ser una app)",
}

export const GOAL_LABELS_ES: Record<PromotionGoal, string> = {
  customers: "conseguir clientes",
  sales: "vender",
  clients: "conseguir clientes o contratos",
  "freelance-contracts": "conseguir contratos freelance",
  employment: "conseguir empleo o encontrar a la persona adecuada",
  leads: "generar contactos interesados",
  traffic: "llevar tráfico al enlace principal",
  audience: "hacer crecer la audiencia",
  awareness: "dar visibilidad a la marca",
  signups: "conseguir registros o usuarios",
  launch: "lanzar y conseguir los primeros usuarios",
  partners: "encontrar socios o aliados",
  investors: "atraer inversores",
  subscribers: "conseguir suscriptores",
  "local-visibility": "que te encuentren en tu zona",
  reputation: "construir reputación",
  bookings: "conseguir reservas",
  visibility: "dar visibilidad",
  collaborators: "encontrar colaboradores",
  custom: "el objetivo que declaró la persona (sin inventar otro)",
}
