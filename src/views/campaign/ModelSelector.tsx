import { useEffect, useMemo, useRef, useState } from "react"
import { Check, ChevronDown, ChevronRight, Clock, Loader2, Search, Star, Tag, X } from "lucide-react"
import { Skeleton } from "../../components/primitives"
import { useI18n } from "../../i18n"
import { medfex } from "../../services"
import { createLogger, errorMessage } from "../../services/logger"
import type { ModelOptionDTO, ModelRefDTO } from "../../types/backend"
import { formatContextSize, formatTokenLimit, freeModelOptions, groupModelOptions, isAllowedModelOption, matchesModelSearch, modalityLabel, modelDisplayName, modelOptionFromRaw, modelOptionKey, modelOptionsFromRaw, providerInitials, providerNamesFromRaw } from "./modelList"

const selectorLog = createLogger("model-selector")

const CARD_WIDTH = 232
const CARD_GUTTER = 6
const CARD_HOVER_DELAY_MS = 150
const MODALITY_ORDER = ["text", "image", "audio", "video", "pdf", "file"]
const FAVORITES_STORAGE_KEY = "medfex:model-favorites"
const RECENTS_STORAGE_KEY = "medfex:model-recents"
const COLLAPSED_STORAGE_KEY = "medfex:model-collapsed-sections"
const MAX_RECENT_MODELS = 6

interface ModelSelectorProps {
  current?: ModelRefDTO
  switching: boolean
  onSelectModel: (option: ModelOptionDTO) => Promise<boolean>
}

interface SelectorSection {
  sectionKey: string
  label: string
  kind: "favorites" | "recent" | "free" | "provider"
  providerID?: string
  items: ModelOptionDTO[]
}

interface NavEntry {
  navID: string
  sectionKey: string
  item: ModelOptionDTO
}

function loadStoredKeys(storageKey: string): string[] {
  try {
    const raw = window.localStorage.getItem(storageKey)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string" && entry.length > 0) : []
  } catch (err) {
    selectorLog.debug(`no se pudieron leer las claves guardadas del selector (${storageKey})`, errorMessage(err))
    return []
  }
}

function storeKeys(storageKey: string, keys: string[]) {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(keys))
  } catch (err) {
    selectorLog.debug(`no se pudieron guardar las claves del selector (${storageKey})`, errorMessage(err))
  }
}

function ProviderMark({ name, className }: { name: string; className?: string }) {
  return (
    <span className={`model-provider-mark${className ? ` ${className}` : ""}`} aria-hidden="true">
      {providerInitials(name)}
    </span>
  )
}

export default function ModelSelector({ current, switching, onSelectModel }: ModelSelectorProps) {
  const { t, locale } = useI18n()
  const [open, setOpen] = useState(false)
  const [options, setOptions] = useState<ModelOptionDTO[]>([])
  const [defaultOption, setDefaultOption] = useState<ModelOptionDTO | undefined>(undefined)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [activeNavID, setActiveNavID] = useState<string | undefined>(undefined)
  const [favorites, setFavorites] = useState<string[]>(() => loadStoredKeys(FAVORITES_STORAGE_KEY))
  const [recents, setRecents] = useState<string[]>(() => loadStoredKeys(RECENTS_STORAGE_KEY))
  const [collapsedSections, setCollapsedSections] = useState<string[]>(() => loadStoredKeys(COLLAPSED_STORAGE_KEY))
  const [cardNavID, setCardNavID] = useState<string | undefined>(undefined)
  const [cardPos, setCardPos] = useState<{ left: number; top: number } | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const cardTimerRef = useRef<number | undefined>(undefined)
  const loadedRef = useRef(false)

  const effectiveCurrent = current ?? (defaultOption ? { providerID: defaultOption.providerID, id: defaultOption.id } : undefined)
  const currentKey = effectiveCurrent ? modelOptionKey(effectiveCurrent) : undefined
  const displayName = modelDisplayName(effectiveCurrent, options) ?? defaultOption?.name
  const currentProviderName = effectiveCurrent
    ? (options.find((option) => option.key === currentKey)?.providerName ?? effectiveCurrent.providerID)
    : undefined
  const searching = search.trim().length > 0

  const sections = useMemo<SelectorSection[]>(() => {
    const byKey = new Map(options.map((option) => [option.key, option]))
    const favoriteItems = favorites.flatMap((key) => {
      const option = byKey.get(key)
      return option && (!searching || matchesModelSearch(search, [option.name, option.id, option.providerName, option.providerID])) ? [option] : []
    })
    const favoriteKeySet = new Set(favorites)
    const recentItems = recents.flatMap((key) => {
      if (favoriteKeySet.has(key)) return []
      const option = byKey.get(key)
      return option && (!searching || matchesModelSearch(search, [option.name, option.id, option.providerName, option.providerID])) ? [option] : []
    })
    const providerSections = groupModelOptions(options, search, effectiveCurrent).map((group) => ({
      sectionKey: `provider:${group.providerID}`,
      label: group.providerName,
      kind: "provider" as const,
      providerID: group.providerID,
      items: group.items,
    }))
    const freeItems = freeModelOptions(options, search)
    const result: SelectorSection[] = []
    if (favoriteItems.length) result.push({ sectionKey: "favorites", label: t.modelFavorites, kind: "favorites", items: favoriteItems })
    if (recentItems.length) result.push({ sectionKey: "recent", label: t.modelRecent, kind: "recent", items: recentItems })
    if (freeItems.length) result.push({ sectionKey: "free", label: t.modelFree, kind: "free", items: freeItems })
    return [...result, ...providerSections]
  }, [options, favorites, recents, search, searching, effectiveCurrent, t])

  const isCollapsed = (sectionKey: string) => !searching && collapsedSections.includes(sectionKey)

  const navEntries = useMemo<NavEntry[]>(() =>
    sections.flatMap((section) =>
      isCollapsed(section.sectionKey)
        ? []
        : section.items.map((item) => ({ navID: `${section.sectionKey}:${item.key}`, sectionKey: section.sectionKey, item })),
    ),
  [sections, collapsedSections, searching])

  const activeIndex = navEntries.findIndex((entry) => entry.navID === activeNavID)
  const activeEntry = activeIndex >= 0 ? navEntries[activeIndex] : undefined
  const cardEntry = cardNavID ? navEntries.find((entry) => entry.navID === cardNavID) : undefined

  function placeCardForNav(navID: string) {
    const wrap = wrapRef.current
    if (!wrap) return
    let escaped = navID
    try { escaped = CSS.escape(navID) } catch { selectorLog.debug("sin CSS.escape para colocar la tarjeta del modelo") }
    const rowEl = wrap.querySelector<HTMLElement>(`[data-nav-id="${escaped}"]`)
    const popEl = wrap.querySelector<HTMLElement>(".model-popover")
    if (!rowEl || !popEl) return
    const wrapRect = wrap.getBoundingClientRect()
    const rowRect = rowEl.getBoundingClientRect()
    const popRect = popEl.getBoundingClientRect()
    let leftVp = rowRect.right + CARD_GUTTER
    if (leftVp + CARD_WIDTH > window.innerWidth - 8) leftVp = popRect.left - CARD_GUTTER - CARD_WIDTH
    leftVp = Math.max(8, Math.min(leftVp, window.innerWidth - CARD_WIDTH - 8))
    let topVp = rowRect.top
    const maxTop = Math.max(popRect.top, popRect.bottom - 170)
    if (topVp > maxTop) topVp = maxTop
    const next = { left: leftVp - wrapRect.left, top: topVp - wrapRect.top }
    setCardPos((prev) => (prev && prev.left === next.left && prev.top === next.top ? prev : next))
  }

  function clearCardTimer() {
    if (cardTimerRef.current !== undefined) {
      window.clearTimeout(cardTimerRef.current)
      cardTimerRef.current = undefined
    }
  }

  function showCardFor(navID: string) {
    clearCardTimer()
    setCardNavID(navID)
  }

  function onRowEnter(navID: string) {
    setActiveNavID(navID)
    clearCardTimer()
    setCardNavID(undefined)
    cardTimerRef.current = window.setTimeout(() => setCardNavID(navID), CARD_HOVER_DELAY_MS)
  }

  function hideCard() {
    clearCardTimer()
    setCardNavID(undefined)
  }

  async function loadModels(force = false) {
    if (loadedRef.current && !force) return
    setLoading(true)
    setLoadError(null)
    selectorLog.debug(`cargando modelos para elegir${force ? " (recarga)" : ""}`)
    const [modelsResult, providersResult, defaultResult] = await Promise.allSettled([
      medfex.catalog.models(),
      medfex.catalog.providers(),
      medfex.catalog.defaultModel(),
    ])
    if (modelsResult.status === "rejected") {
      selectorLog.error("no se pudieron cargar los modelos para elegir", errorMessage(modelsResult.reason))
      setLoadError(t.modelLoadError)
      setLoading(false)
      return
    }
    const providerNames = providersResult.status === "fulfilled" ? providerNamesFromRaw(providersResult.value) : new Map<string, string>()
    if (providersResult.status === "rejected") selectorLog.debug("sin nombres de proveedor para agrupar modelos; uso el identificador", errorMessage(providersResult.reason))
    const loaded = modelOptionsFromRaw(modelsResult.value, providerNames).filter(isAllowedModelOption)
    setOptions(loaded)
    if (defaultResult.status === "fulfilled") {
      const fallback = modelOptionFromRaw(defaultResult.value, providerNames)
      if (fallback) setDefaultOption(fallback)
    } else {
      selectorLog.debug("modelo por defecto no disponible para el selector", errorMessage(defaultResult.reason))
    }
    if (loaded.length === 0) {
      selectorLog.warn("el catálogo de modelos llegó vacío; se reintentará al volver a abrir el selector")
      setLoadError(t.modelLoadError)
      setLoading(false)
      return
    }
    loadedRef.current = true
    setLoading(false)
    selectorLog.info(`catálogo de modelos listo para elegir: ${loaded.length} modelo(s) en ${new Set(loaded.map((option) => option.providerID)).size} proveedor(es)`)
  }

  function close(restoreFocus: boolean) {
    setOpen(false)
    setSearch("")
    setActiveNavID(undefined)
    hideCard()
    setCardPos(null)
    if (restoreFocus) triggerRef.current?.focus()
  }

  function firstNavForCurrent(): string | undefined {
    if (!currentKey) return navEntries[0]?.navID
    return navEntries.find((entry) => entry.item.key === currentKey)?.navID ?? navEntries[0]?.navID
  }

  function openSelector() {
    if (switching) return
    selectorLog.debug("abriendo el selector de modelo del chat")
    setOpen(true)
    setActiveNavID(currentKey ? navEntries.find((entry) => entry.item.key === currentKey)?.navID ?? navEntries[0]?.navID : navEntries[0]?.navID)
    void loadModels()
    requestAnimationFrame(() => searchRef.current?.focus())
  }

  function rememberRecent(option: ModelOptionDTO) {
    const next = [option.key, ...recents.filter((key) => key !== option.key)].slice(0, MAX_RECENT_MODELS)
    setRecents(next)
    storeKeys(RECENTS_STORAGE_KEY, next)
  }

  async function choose(option: ModelOptionDTO) {
    selectorLog.info(`modelo elegido en el chat: ${option.key}`)
    close(false)
    triggerRef.current?.focus()
    const switched = await onSelectModel(option).catch((err) => {
      selectorLog.error("el cambio de modelo desde el selector falló", errorMessage(err))
      return false
    })
    if (switched) rememberRecent(option)
  }

  function toggleFavorite(option: ModelOptionDTO) {
    const next = favorites.includes(option.key) ? favorites.filter((key) => key !== option.key) : [option.key, ...favorites]
    setFavorites(next)
    storeKeys(FAVORITES_STORAGE_KEY, next)
    selectorLog.debug(`favoritos del selector actualizados (${next.length} modelo(s))`)
    searchRef.current?.focus()
  }

  function toggleSection(sectionKey: string) {
    const next = collapsedSections.includes(sectionKey)
      ? collapsedSections.filter((key) => key !== sectionKey)
      : [...collapsedSections, sectionKey]
    setCollapsedSections(next)
    storeKeys(COLLAPSED_STORAGE_KEY, next)
  }

  function moveActive(delta: number) {
    if (!navEntries.length) return
    const start = activeIndex >= 0 ? activeIndex : 0
    const next = navEntries[(start + delta + navEntries.length) % navEntries.length]!.navID
    setActiveNavID(next)
    showCardFor(next)
  }

  function onSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      close(true)
      return
    }
    if (event.key === "Tab") {
      close(false)
      return
    }
    if (event.altKey || event.metaKey) return
    if (event.key === "ArrowDown") {
      event.preventDefault()
      moveActive(1)
      return
    }
    if (event.key === "ArrowUp") {
      event.preventDefault()
      moveActive(-1)
      return
    }
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault()
      if (activeEntry) void choose(activeEntry.item)
    }
  }

  function onSearchChange(value: string) {
    setSearch(value)
    const first = navEntries.find((entry) =>
      value.trim()
        ? matchesModelSearch(value, [entry.item.name, entry.item.id, entry.item.providerName, entry.item.providerID])
        : true,
    )
    setActiveNavID(first?.navID)
    if (first) showCardFor(first.navID)
    else hideCard()
  }

  useEffect(() => {
    if (!open) return
    if (!loading && navEntries.length && (!activeEntry || !navEntries.some((entry) => entry.navID === activeNavID))) {
      setActiveNavID(search ? navEntries[0]!.navID : firstNavForCurrent())
    }
    const onPointerDown = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) close(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        close(true)
      }
    }
    document.addEventListener("pointerdown", onPointerDown)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [open, navEntries, activeNavID, activeEntry, currentKey, loading, search])

  useEffect(() => {
    if (!open || !activeNavID || !wrapRef.current) return
    let escaped = activeNavID
    try { escaped = CSS.escape(activeNavID) } catch { selectorLog.debug("sin CSS.escape para marcar la opción activa del selector") }
    wrapRef.current.querySelector(`[data-nav-id="${escaped}"]`)?.scrollIntoView({ block: "nearest" })
  }, [open, activeNavID])

  useEffect(() => {
    if (!open || !cardNavID) return
    placeCardForNav(cardNavID)
    const scrollEl = scrollRef.current
    const reposition = () => placeCardForNav(cardNavID)
    scrollEl?.addEventListener("scroll", reposition, { passive: true })
    window.addEventListener("resize", reposition)
    return () => {
      scrollEl?.removeEventListener("scroll", reposition)
      window.removeEventListener("resize", reposition)
    }
  }, [open, cardNavID])

  function cardRowsFor(item: ModelOptionDTO): Array<{ label: string; value: string }> {
    const modalityLabels: Record<string, string> = {
      text: t.modalityText,
      image: t.modalityImage,
      audio: t.modalityAudio,
      video: t.modalityVideo,
      pdf: t.modalityPdf,
      file: t.modalityFile,
    }
    const formatModalities = (mods: string[]) => {
      const rank = (modality: string) => {
        const index = MODALITY_ORDER.indexOf(modality)
        return index >= 0 ? index : MODALITY_ORDER.length
      }
      return [...mods].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)).map((modality) => modalityLabel(modality, modalityLabels)).join(", ")
    }
    const suffix = [item.latest ? t.modelTagLatest : "", item.free ? t.modelTagFree : ""].filter(Boolean).join(", ")
    const rows: Array<{ label: string; value: string }> = [
      { label: t.modelCardModel, value: suffix ? `${item.name} (${suffix})` : item.name },
      { label: t.modelCardProvider, value: item.providerName },
    ]
    if (item.inputModalities.length) rows.push({ label: t.modelCardInputs, value: formatModalities(item.inputModalities) })
    if (item.outputModalities.length && !(item.outputModalities.length === 1 && item.outputModalities[0] === "text")) {
      rows.push({ label: t.modelCardOutputs, value: formatModalities(item.outputModalities) })
    }
    if (item.supportsTools !== undefined) rows.push({ label: t.modelCardTools, value: item.supportsTools ? t.modelYes : t.modelNo })
    if (item.reasoning !== undefined) rows.push({ label: t.modelCardReasoning, value: item.reasoning ? t.modelYes : t.modelNo })
    if (item.contextLimit) rows.push({ label: t.modelCardContext, value: formatTokenLimit(item.contextLimit, locale) })
    if (item.outputLimit) rows.push({ label: t.modelCardOutputLimit, value: formatTokenLimit(item.outputLimit, locale) })
    return rows
  }

  function renderSectionHeader(section: SelectorSection) {
    const collapsed = isCollapsed(section.sectionKey)
    return (
      <button
        type="button"
        className="model-popover-group-label"
        aria-expanded={!collapsed}
        onClick={() => toggleSection(section.sectionKey)}
      >
        {section.kind === "favorites" ? (
          <Star size={14} className="model-section-icon model-section-icon-fav" fill="currentColor" />
        ) : section.kind === "recent" ? (
          <Clock size={14} className="model-section-icon" />
        ) : section.kind === "free" ? (
          <Tag size={14} className="model-section-icon" />
        ) : (
          <ProviderMark name={section.label} />
        )}
        <span className="model-popover-group-name">{section.label}</span>
        <span className={`model-popover-group-chevron${collapsed ? " is-visible" : ""}`}>
          {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
        </span>
      </button>
    )
  }

  function renderRow(section: SelectorSection, item: ModelOptionDTO, navID: string) {
    const navIndex = navEntries.findIndex((entry) => entry.navID === navID)
    const isActive = navID === activeNavID
    const isCurrent = item.key === currentKey
    const favorite = favorites.includes(item.key)
    const contextSize = formatContextSize(item.contextLimit)
    const showProviderMark = section.kind !== "provider"
    return (
      <div
        key={navID}
        id={`model-option-${navIndex}`}
        role="option"
        aria-selected={isCurrent}
        data-nav-id={navID}
        data-selected-model={isCurrent ? true : undefined}
        className={`model-popover-item${isActive ? " is-active" : ""}${isCurrent ? " is-current" : ""}`}
        title={`${item.providerName} · ${item.id}`}
        onMouseEnter={() => onRowEnter(navID)}
        onClick={() => void choose(item)}
      >
        <span className="model-popover-item-main">
          {showProviderMark && <ProviderMark name={item.providerName} />}
          <span className="model-popover-item-name">{item.name}</span>
          {contextSize && <span className="model-popover-context">{contextSize}</span>}
          {item.free && <span className="model-tag">{t.modelTagFree}</span>}
          {item.latest && <span className="model-tag">{t.modelTagLatest}</span>}
        </span>
        {isCurrent && <Check size={15} className="model-popover-check" aria-label={t.modelCurrent} />}
        <button
          type="button"
          className={`model-popover-star${favorite ? " is-favorite" : ""}`}
          aria-label={favorite ? t.modelUnfavorite : t.modelFavorite}
          aria-pressed={favorite}
          title={favorite ? t.modelUnfavorite : t.modelFavorite}
          onMouseDown={(event) => { event.preventDefault(); event.stopPropagation() }}
          onClick={(event) => { event.preventDefault(); event.stopPropagation(); toggleFavorite(item) }}
        >
          <Star size={14} fill={favorite ? "currentColor" : "none"} />
        </button>
      </div>
    )
  }

  return (
    <div className="model-popover-wrap" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className="model-chip"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={displayName ? `${t.chooseModel}: ${displayName}` : t.chooseModel}
        title={displayName ?? t.chooseModel}
        disabled={switching}
        onClick={() => (open ? close(true) : openSelector())}
      >
        {switching ? (
          <Loader2 size={14} className="spin model-chip-spinner" />
        ) : currentProviderName ? (
          <ProviderMark name={currentProviderName} />
        ) : null}
        <span className="model-chip-name">{displayName ?? t.chooseModel}</span>
        <ChevronDown size={15} className="model-chip-chevron" />
      </button>
      {open && (
        <>
        <div className="model-popover" role="dialog" aria-label={t.chooseModel}>
          <div className="model-popover-search">
            <Search size={14} className="model-popover-search-icon" />
            <input
              ref={searchRef}
              type="text"
              role="combobox"
              value={search}
              placeholder={t.modelSearchPlaceholder}
              aria-label={t.modelSearchPlaceholder}
              aria-expanded={true}
              aria-controls="model-selector-list"
              aria-autocomplete="list"
              aria-activedescendant={activeIndex >= 0 ? `model-option-${activeIndex}` : undefined}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              onChange={(event) => onSearchChange(event.target.value)}
              onKeyDown={onSearchKeyDown}
            />
            {search.trim() && (
              <button
                type="button"
                className="model-popover-clear"
                aria-label={t.clearSearch}
                title={t.clearSearch}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onSearchChange("")}
              >
                <X size={13} />
              </button>
            )}
          </div>
          {loading && options.length === 0 ? (
            <div className="model-popover-state model-popover-loading" role="status" aria-label={t.modelLoading} aria-busy="true">
              <div className="model-skeleton-stack" aria-hidden="true">
                <Skeleton className="skeleton-line" style={{ width: "42%", height: 12 }} />
                {[88, 64, 76, 52, 70].map((width) => (
                  <div key={width} className="model-skeleton-row">
                    <Skeleton className="skeleton-mark" />
                    <Skeleton className="skeleton-line" style={{ width: `${width}%`, flex: 1 }} />
                    <Skeleton className="skeleton-chip" style={{ width: 44, height: 20 }} />
                  </div>
                ))}
              </div>
            </div>
          ) : loadError ? (
            <div className="model-popover-state" role="alert">
              <span>{loadError}</span>
              <button type="button" className="btn btn-sm" onClick={() => void loadModels(true)} disabled={loading}>
                {loading ? <Loader2 size={13} className="spin" /> : null} {t.retry}
              </button>
            </div>
          ) : sections.length === 0 ? (
            <div className="model-popover-state">{t.modelEmpty}</div>
          ) : (
            <>
              <div className="model-popover-scroll" id="model-selector-list" role="listbox" aria-label={t.chooseModel} ref={scrollRef} onMouseLeave={hideCard}>
                {sections.map((section) => (
                  <div key={section.sectionKey} role="group" aria-label={section.label}>
                    {renderSectionHeader(section)}
                    {!isCollapsed(section.sectionKey) && section.items.map((item) => renderRow(section, item, `${section.sectionKey}:${item.key}`))}
                  </div>
                ))}
              </div>
              <div className="model-popover-footer">{t.modelKeyboardHint}</div>
            </>
          )}
        </div>
        {cardEntry && cardPos && (
          <div className="model-popover-card" role="tooltip" style={{ left: cardPos.left, top: cardPos.top }}>
            {cardRowsFor(cardEntry.item).map((row) => (
              <div key={row.label} className="model-card-row">
                <span className="model-card-label">{row.label}</span>
                <span className="model-card-value" title={row.value}>{row.value}</span>
              </div>
            ))}
          </div>
        )}
        </>
      )}
    </div>
  )
}
