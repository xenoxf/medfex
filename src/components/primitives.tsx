import type { ReactNode } from "react"
import { Search, X } from "lucide-react"

type BannerTone = "warn" | "err" | "info" | "ok"

export function campaignTitle(campaign: { slug: string; input?: { targetName?: string; appName?: string; prompt?: string } }): string {
  if (campaign.input?.targetName?.trim()) return campaign.input.targetName.trim()
  if (campaign.input?.appName?.trim()) return campaign.input.appName.trim()
  const prompt = campaign.input?.prompt?.trim().split("\n")[0]?.trim() ?? ""
  if (!prompt) return campaign.slug
  if (prompt.length <= 56) return prompt
  const cut = prompt.slice(0, 56)
  const lastSpace = cut.lastIndexOf(" ")
  return `${(lastSpace > 24 ? cut.slice(0, lastSpace) : cut).trim()}…`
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
