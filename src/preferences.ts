export type Lang = "es" | "en"
export type ThemeMode = "system" | "light" | "dark"
export type Accent = "amber" | "green" | "blue" | "rose"
export type Density = "comfortable" | "compact"

export interface Preferences {
  lang: Lang
  theme: ThemeMode
  accent: Accent
  density: Density
}

export const DEFAULT_PREFERENCES: Preferences = {
  lang: "es",
  theme: "system",
  accent: "amber",
  density: "comfortable",
}

const STORAGE_KEY = "medfex:preferences:v1"

const LANGS: Lang[] = ["es", "en"]
const THEMES: ThemeMode[] = ["system", "light", "dark"]
const ACCENTS: Accent[] = ["amber", "green", "blue", "rose"]
const DENSITIES: Density[] = ["comfortable", "compact"]

export function loadPreferences(): Preferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_PREFERENCES }
    const parsed = JSON.parse(raw) as Partial<Preferences>
    return {
      lang: LANGS.includes(parsed.lang as Lang) ? (parsed.lang as Lang) : DEFAULT_PREFERENCES.lang,
      theme: THEMES.includes(parsed.theme as ThemeMode) ? (parsed.theme as ThemeMode) : DEFAULT_PREFERENCES.theme,
      accent: ACCENTS.includes(parsed.accent as Accent) ? (parsed.accent as Accent) : DEFAULT_PREFERENCES.accent,
      density: DENSITIES.includes(parsed.density as Density) ? (parsed.density as Density) : DEFAULT_PREFERENCES.density,
    }
  } catch {
    return { ...DEFAULT_PREFERENCES }
  }
}

export function savePreferences(prefs: Preferences) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs)) } catch { return }
}

export function applyPreferences(prefs: Preferences) {
  const root = document.documentElement
  root.dataset.theme = prefs.theme
  root.dataset.accent = prefs.accent
  root.dataset.density = prefs.density
  root.lang = prefs.lang
}
