export interface LoginSpec {
  platform?: string
  url?: string
  title?: string
  reason?: string
}

export type ChatSegment =
  | { kind: "text"; text: string }
  | { kind: "login"; spec: LoginSpec }

const LOGIN_BLOCK = /```medfex-login\s*\n?([\s\S]*?)```/g

function clean(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}

export function parseLoginSpec(raw: string): LoginSpec {
  const content = raw.trim()
  if (!content) return {}
  try {
    const parsed = JSON.parse(content) as Record<string, unknown>
    const platform = clean(parsed.platform) ?? clean(parsed.channelID) ?? clean(parsed.channel)
    const url = clean(parsed.url) ?? clean(parsed.authUrl) ?? clean(parsed.loginUrl)
    return {
      platform: platform?.toLowerCase(),
      url,
      title: clean(parsed.title) ?? clean(parsed.label),
      reason: clean(parsed.reason) ?? clean(parsed.message),
    }
  } catch {
    if (/^https?:\/\//i.test(content)) return { url: content.split(/\s+/)[0] }
    return { platform: content.toLowerCase() }
  }
}

export function parseChatSegments(text: string): ChatSegment[] {
  const segments: ChatSegment[] = []
  let lastIndex = 0
  for (const match of text.matchAll(LOGIN_BLOCK)) {
    const index = match.index ?? 0
    if (index > lastIndex) segments.push({ kind: "text", text: text.slice(lastIndex, index) })
    segments.push({ kind: "login", spec: parseLoginSpec(match[1] ?? "") })
    lastIndex = index + match[0].length
  }
  if (segments.length === 0) return [{ kind: "text", text }]
  if (lastIndex < text.length) segments.push({ kind: "text", text: text.slice(lastIndex) })
  return segments.filter((s) => s.kind !== "text" || s.text.trim() !== "")
}

export function hasLoginBlock(text: string): boolean {
  return parseChatSegments(text).some((s) => s.kind === "login")
}

export function extractUrls(text: string): string[] {
  const found = text.match(/https?:\/\/[^\s)`"'<]+/g) ?? []
  const seen = new Set<string>()
  const urls: string[] = []
  for (const raw of found) {
    const url = raw.replace(/[.,;:`]+$/, "")
    if (seen.has(url)) continue
    seen.add(url)
    urls.push(url)
  }
  return urls
}

export function chatTextUrls(text: string): string[] {
  const visible = parseChatSegments(text)
    .flatMap((segment) => (segment.kind === "text" ? [segment.text] : []))
    .join("\n")
  return extractUrls(visible)
}
