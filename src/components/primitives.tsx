import type { CSSProperties, ReactNode } from "react"
import { Search, X } from "lucide-react"

type BannerTone = "warn" | "err" | "info" | "ok"

function truncateTitle(text: string): string {
  if (text.length <= 56) return text
  const cut = text.slice(0, 56)
  const lastSpace = cut.lastIndexOf(" ")
  return `${(lastSpace > 24 ? cut.slice(0, lastSpace) : cut).trim()}…`
}

export function campaignTitle(campaign: { slug: string; input?: { targetName?: string; appName?: string; prompt?: string } }): string {
  if (campaign.input?.targetName?.trim()) return truncateTitle(campaign.input.targetName.trim())
  if (campaign.input?.appName?.trim()) return truncateTitle(campaign.input.appName.trim())
  const prompt = campaign.input?.prompt?.trim().split("\n")[0]?.trim() ?? ""
  if (!prompt) return campaign.slug
  return truncateTitle(prompt)
}

export function Skeleton({ className, style }: { className?: string; style?: CSSProperties }) {
  return <div className={`skeleton${className ? ` ${className}` : ""}`} style={style} aria-hidden="true" />
}

export function ChatMessagesSkeleton() {
  return (
    <div className="chat-col" aria-hidden="true">
      <div className="msg skeleton-group">
        <Skeleton className="skeleton-line" style={{ width: "92%" }} />
        <Skeleton className="skeleton-line" style={{ width: "78%" }} />
        <Skeleton className="skeleton-line" style={{ width: "61%" }} />
      </div>
      <Skeleton className="skeleton-user-bubble" />
      <div className="msg skeleton-group">
        <Skeleton className="skeleton-line" style={{ width: "85%" }} />
        <Skeleton className="skeleton-line" style={{ width: "66%" }} />
      </div>
    </div>
  )
}

export function ChatComposerSkeleton() {
  return (
    <div className="composer-wrap" aria-hidden="true">
      <div className="composer">
        <Skeleton className="skeleton-line" style={{ width: "52%", height: 18, margin: "6px 8px 10px" }} />
        <div className="composer-row">
          <Skeleton className="skeleton-chip" style={{ width: 120 }} />
          <span className="spacer" />
          <Skeleton className="skeleton-circle" />
        </div>
      </div>
    </div>
  )
}

export function Banner({ tone, children, action }: { tone: BannerTone; children: ReactNode; action?: ReactNode }) {
  return (
    <div className={`banner banner-${tone}`} role={tone === "info" || tone === "ok" ? "status" : "alert"}>
      <div className="banner-body">{children}</div>
      {action}
    </div>
  )
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty-note empty-state">
      <div className="empty-title">{title}</div>
      {children}
      {action && <div className="empty-action">{action}</div>}
    </div>
  )
}

export function SearchField({
  value,
  onChange,
  placeholder,
  label,
  clearLabel,
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  label: string
  clearLabel?: string
}) {
  return (
    <div className={`search-field${value ? " has-value" : ""}`}>
      <Search size={15} className="search-icon" aria-hidden />
      <input
        className="input"
        placeholder={placeholder}
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape" && value) onChange("") }}
      />
      {value && (
        <button
          className="btn btn-ghost btn-icon search-clear"
          onClick={() => onChange("")}
          aria-label={clearLabel}
          title={clearLabel}
        >
          <X size={14} />
        </button>
      )}
    </div>
  )
}
