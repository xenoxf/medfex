import type { ReactNode } from "react"
import { Contrast, Globe, LayoutGrid, Monitor, Moon, Palette, Sun, Type } from "lucide-react"
import { Banner } from "../components/primitives"
import { useI18n } from "../i18n"
import { applyPreferences, type Accent, type Density, type Lang, type ThemeMode } from "../preferences"
import { createLogger } from "../services/logger"
import { useAppStore } from "../store"

const settingsLog = createLogger("settings")

const ACCENT_SWATCHES: Array<{ id: Accent; color: string }> = [
  { id: "amber", color: "#b45309" },
  { id: "green", color: "#15803d" },
  { id: "blue", color: "#1d4ed8" },
  { id: "rose", color: "#be185d" },
]

function PrefSection({ icon, title, desc, children }: { icon: ReactNode; title: string; desc: string; children: ReactNode }) {
  return (
    <section className="card pref-section">
      <div className="pref-head">
        <span style={{ color: "var(--accent)", display: "inline-flex" }}>{icon}</span>
        <h2 className="section-title">{title}</h2>
      </div>
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>{desc}</p>
      {children}
    </section>
  )
}

export default function SettingsView() {
  const { t } = useI18n()
  const prefs = useAppStore((s) => s.prefs)
  const setPrefs = useAppStore((s) => s.setPrefs)

  function update(patch: Parameters<typeof setPrefs>[0]) {
    setPrefs(patch)
    const current = useAppStore.getState().prefs
    applyPreferences(current)
    settingsLog.info(`preferencia cambiada: ${JSON.stringify(patch)}`)
  }

  const themeOptions: Array<{ id: ThemeMode; label: string; icon: ReactNode }> = [
    { id: "system", label: t.themeSystem, icon: <Monitor size={15} /> },
    { id: "light", label: t.themeLight, icon: <Sun size={15} /> },
    { id: "dark", label: t.themeDark, icon: <Moon size={15} /> },
  ]

  const accentLabels: Record<Accent, string> = {
    amber: t.accentAmber,
    green: t.accentGreen,
    blue: t.accentBlue,
    rose: t.accentRose,
  }

  return (
    <div className="central-scroll">
      <h1 className="board-title">{t.settingsTitle}</h1>
      <p className="board-sub">{t.settingsSubtitle}</p>

      <div style={{ padding: "18px var(--gutter) 32px", maxWidth: 860, display: "flex", flexDirection: "column", gap: 16 }}>
        <Banner tone="info">{t.prefsNote}</Banner>

        <PrefSection icon={<Globe size={16} />} title={t.languageTitle} desc={t.languageDesc}>
          <div className="pref-options" role="radiogroup" aria-label={t.languageTitle}>
            {(["es", "en"] as Lang[]).map((lang) => (
              <label key={lang} className={`pref-option${prefs.lang === lang ? " is-selected" : ""}`}>
                <input
                  type="radio"
                  name="prefs-lang"
                  value={lang}
                  checked={prefs.lang === lang}
                  onChange={() => update({ lang })}
                />
                <Type size={15} style={{ color: "var(--text-2)" }} />
                {lang === "es" ? "Español" : "English"}
              </label>
            ))}
          </div>
        </PrefSection>

        <PrefSection icon={<Contrast size={16} />} title={t.themeTitle} desc={t.themeDesc}>
          <div className="pref-options" role="radiogroup" aria-label={t.themeTitle}>
            {themeOptions.map((o) => (
              <label key={o.id} className={`pref-option${prefs.theme === o.id ? " is-selected" : ""}`}>
                <input
                  type="radio"
                  name="prefs-theme"
                  value={o.id}
                  checked={prefs.theme === o.id}
                  onChange={() => update({ theme: o.id })}
                />
                <span style={{ color: "var(--text-2)", display: "inline-flex" }}>{o.icon}</span>
                {o.label}
              </label>
            ))}
          </div>
        </PrefSection>

        <PrefSection icon={<Palette size={16} />} title={t.accentTitle} desc={t.accentDesc}>
          <div className="pref-options" role="radiogroup" aria-label={t.accentTitle}>
            {ACCENT_SWATCHES.map((a) => (
              <label key={a.id} className={`pref-option${prefs.accent === a.id ? " is-selected" : ""}`}>
                <input
                  type="radio"
                  name="prefs-accent"
                  value={a.id}
                  checked={prefs.accent === a.id}
                  onChange={() => update({ accent: a.id })}
                />
                <span className="pref-swatch" style={{ background: a.color }} aria-hidden />
                {accentLabels[a.id]}
              </label>
            ))}
          </div>
        </PrefSection>

        <PrefSection icon={<LayoutGrid size={16} />} title={t.densityTitle} desc={t.densityDesc}>
          <div className="pref-options" role="radiogroup" aria-label={t.densityTitle}>
            {(["comfortable", "compact"] as Density[]).map((d) => (
              <label key={d} className={`pref-option${prefs.density === d ? " is-selected" : ""}`}>
                <input
                  type="radio"
                  name="prefs-density"
                  value={d}
                  checked={prefs.density === d}
                  onChange={() => update({ density: d })}
                />
                {d === "comfortable" ? t.densityComfortable : t.densityCompact}
              </label>
            ))}
          </div>
        </PrefSection>
      </div>
    </div>
  )
}
