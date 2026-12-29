import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useOverlayLayer } from "@sma1lboy/rove-ui/dialog-parts/layer.ts"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { t, useLocale } from "../i18n/index.ts"
import { workspaceText } from "../keys/keymap-text.ts"
import { lastReply, requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { backPanel, backSwiping } from "../shell/back/back-swipe.ts"
import { beforeLayer } from "../shell/back/layers.ts"
import { narrowPane, openPage, useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { composing } from "../terminal/composer/ime.ts"
import { type PageId, closeDialog, settingsAt } from "../ui.ts"
import {
  SETTINGS_BODY,
  SETTINGS_CLOSE,
  SETTINGS_DESC,
  SETTINGS_DIALOG,
  SETTINGS_DIALOG_COLUMN,
  SETTINGS_HEAD,
  SETTINGS_OVERLAY,
  SETTINGS_SCROLL,
  SETTINGS_TITLE,
  SETTINGS_USAGE_CARD,
  settingsPageClass,
} from "../ui/pages/settings.ts"
import { PhoneScreen } from "../ui/phone/phone.tsx"
import { UsageChips } from "../usage/usage-view.tsx"
import { VoiceSection } from "../voice/settings-voice.tsx"
import { WidgetsSection } from "../widgets/widgets-section.tsx"
import { AboutSection } from "./settings-about.tsx"
import { AppearanceSection } from "./settings-appearance.tsx"
import { BrowserSettingsSection } from "./settings-browser.tsx"
import { DevSection } from "./settings-dev.tsx"
import { EnginesSection } from "./settings-engines.tsx"
import { FeedbackSection } from "./settings-feedback.tsx"
import { GeneralSection } from "./settings-general.tsx"
import { KeysSection } from "./settings-keys.tsx"
import { NotificationsSection } from "./settings-notifications.tsx"
import {
  blurSettingsField,
  clearSettingsSearch,
  focusSettingsSearch,
  registerSettingsSearchKeys,
  setSettingsSelected,
  settingsSearch,
} from "./settings-rail-state.ts"
import { SettingsSearchField } from "./settings-search-field.tsx"
import { DesktopSearchResults, PhoneSearchResults } from "./settings-search-results.tsx"
import { type SearchEngineItem, type WebSettingHit, searchWebSettings, sectionLabel } from "./settings-search.ts"
import { SectionList } from "./settings-section-list.tsx"
import { type SettingsSection, backFrom, initialView } from "./settings-sections.ts"

const BODY: Record<SettingsSection, (model: AppModel) => ReactNode> = {
  general: (m) => <GeneralSection model={m} />,
  appearance: (m) => <AppearanceSection model={m} />,
  browser: () => <BrowserSettingsSection />,
  notifications: (m) => <NotificationsSection model={m} />,
  widgets: (m) => <WidgetsSection client={m.client} />,
  keys: (m) => <KeysSection model={m} />,
  engines: (m) => <EnginesSection model={m} />,
  voice: (m) => <VoiceSection client={m.client} />,
  about: (m) => <AboutSection client={m.client} />,
  feedback: (m) => <FeedbackSection model={m} />,
  dev: (m) => <DevSection client={m.client} />,
}

function leaveFor(page: PageId): void {
  closeDialog()
  openPage(page)
}

const FLASH_DURATION_MS = 1800
const FLASH_WAIT_MS = 4000

type EnginesListReply = {
  engines?: readonly { readonly id: string; readonly name?: string; readonly installed?: boolean }[]
}

function toSearchEngines(reply: EnginesListReply | undefined): SearchEngineItem[] {
  return (reply?.engines ?? []).filter((e) => e.installed !== false).map((e) => ({ id: e.id, name: e.name ?? e.id }))
}

function useSearchEngines(client: AppModel["client"]): SearchEngineItem[] {
  const [engines, setEngines] = useState<SearchEngineItem[]>(() =>
    toSearchEngines(lastReply<EnginesListReply>(client, "engines.list", { all: true })),
  )
  useEffect(() => {
    let live = true
    requestRemembered<EnginesListReply>(client, "engines.list", { all: true }).then(
      (reply) => {
        if (live) setEngines(toSearchEngines(reply))
      },
      () => {},
    )
    return () => {
      live = false
    }
  }, [client])
  return engines
}

function useSettingHighlight(
  scrollRef: RefObject<HTMLDivElement | null>,
  highlight: { section: SettingsSection; id: string; seq: number } | null,
  active: boolean,
  section: SettingsSection,
): void {
  useEffect(() => {
    if (!highlight || !active || highlight.section !== section) return
    const root = scrollRef.current
    if (!root) return
    const selector = `[data-setting-id="${CSS.escape(highlight.id)}"]`
    let flashTimer: number | null = null
    let waitTimer: number | null = null
    let flashed: HTMLElement | null = null

    const focusTarget = (el: HTMLElement) => {
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false
      el.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" })
      el.dataset.settingFlash = "true"
      flashed = el
      flashTimer = window.setTimeout(() => {
        delete el.dataset.settingFlash
      }, FLASH_DURATION_MS)
    }

    const immediate = root.querySelector<HTMLElement>(selector)
    if (immediate) {
      focusTarget(immediate)
      return () => {
        if (flashTimer !== null) window.clearTimeout(flashTimer)
        if (flashed) delete flashed.dataset.settingFlash
      }
    }

    const observer = new MutationObserver(() => {
      const found = root.querySelector<HTMLElement>(selector)
      if (!found) return
      observer.disconnect()
      if (waitTimer !== null) window.clearTimeout(waitTimer)
      focusTarget(found)
    })
    observer.observe(root, { childList: true, subtree: true })
    waitTimer = window.setTimeout(() => observer.disconnect(), FLASH_WAIT_MS)
    return () => {
      observer.disconnect()
      if (waitTimer !== null) window.clearTimeout(waitTimer)
      if (flashTimer !== null) window.clearTimeout(flashTimer)
      if (flashed) delete flashed.dataset.settingFlash
    }
  }, [scrollRef, highlight, active, section])
}

export function SettingsPaneBody({
  model,
  section,
  focus,
  scrollRef,
}: {
  model: AppModel
  section: SettingsSection
  focus?: string
  scrollRef: RefObject<HTMLDivElement | null>
}) {
  const [highlight, setHighlight] = useState<{ section: SettingsSection; id: string; seq: number } | null>(() =>
    focus ? { section, id: focus, seq: 1 } : null,
  )
  useEffect(() => {
    if (focus) setHighlight((prev) => ({ section, id: focus, seq: (prev?.seq ?? 0) + 1 }))
  }, [section, focus])
  useSettingHighlight(scrollRef, highlight, true, section)
  return <>{BODY[section](model)}</>
}

export function SettingsSearchPane({ model }: { model: AppModel }) {
  const locale = useLocale()
  const { query, selected } = useStore(settingsSearch)
  const engines = useSearchEngines(model.client)
  // biome-ignore lint/correctness/useExhaustiveDependencies: locale change refreshes localized labels/hints
  const results = useMemo(() => searchWebSettings(query, engines), [query, engines, locale])
  const activeIndex = Math.min(selected, Math.max(0, results.length - 1))

  const pickResult = (hit: WebSettingHit) => {
    clearSettingsSearch()
    if (hit.page) return leaveFor(hit.page)
    settingsAt.set({ section: hit.section, focus: hit.id })
  }

  const latestRef = useRef({ results, activeIndex, pickResult })
  latestRef.current = { results, activeIndex, pickResult }

  useEffect(() => {
    registerSettingsSearchKeys((key) => {
      const { results: hits, activeIndex: idx, pickResult: pick } = latestRef.current
      if (hits.length === 0) return false
      if (key === "ArrowDown") {
        setSettingsSelected(Math.min(hits.length - 1, idx + 1))
        return true
      }
      if (key === "ArrowUp") {
        setSettingsSelected(Math.max(0, idx - 1))
        return true
      }
      const hit = hits[idx]
      if (hit) pick(hit)
      return true
    })
    return () => registerSettingsSearchKeys(null)
  }, [])

  return (
    <DesktopSearchResults
      query={query}
      results={results}
      selected={activeIndex}
      onSelect={setSettingsSelected}
      onPick={pickResult}
      onClear={() => {
        clearSettingsSearch()
        focusSettingsSearch()
      }}
    />
  )
}

export function SettingsDialog({
  model,
  section: opening,
  focus,
}: { model: AppModel; section?: SettingsSection; focus?: string }) {
  const locale = useLocale()
  const [view, setView] = useState(() => initialView(opening))
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState(0)
  const [highlight, setHighlight] = useState<{ section: SettingsSection; id: string; seq: number } | null>(() =>
    opening && focus ? { section: opening, id: focus, seq: 1 } : null,
  )
  const engines = useSearchEngines(model.client)
  const searchRef = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  useOverlayLayer(overlayRef)
  const narrow = useNarrow()

  const searching = query.trim() !== ""
  // biome-ignore lint/correctness/useExhaustiveDependencies: locale change refreshes localized labels/hints
  const results = useMemo(() => searchWebSettings(query, engines, narrow), [query, engines, narrow, locale])
  const activeIndex = Math.min(selected, Math.max(0, results.length - 1))

  const clearSearch = () => {
    setQuery("")
    setSelected(0)
  }

  const pickResult = (hit: WebSettingHit) => {
    if (hit.page) return leaveFor(hit.page)
    if (!searching) beforeLayer()
    clearSearch()
    setView({ section: hit.section, drilled: true })
    setHighlight((prev) => ({ section: hit.section, id: hit.id, seq: (prev?.seq ?? 0) + 1 }))
  }

  const back = () => {
    if (searching) {
      clearSearch()
      return
    }
    if (backFrom(view, narrow) === "list") setView({ ...view, drilled: false })
    else closeDialog()
  }

  useEffect(() => {
    const dialog = document.querySelector<HTMLElement>(".dialog")
    if (dialog && !dialog.contains(document.activeElement)) dialog.focus()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      if (e.key === "Escape") {
        e.preventDefault()
        back()
        return
      }
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const target = e.target
        if (
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          target instanceof HTMLSelectElement
        )
          return
        e.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  const swiping = useStore(backSwiping) === "panel" && narrow && view.drilled
  const showList = !narrow || !view.drilled || swiping
  const showSection = !narrow || view.drilled

  useSettingHighlight(scrollRef, highlight, showSection && !searching, view.section)

  const onSearchKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (composing(e)) return
    if (e.key === "ArrowDown" && results.length > 0) {
      e.preventDefault()
      setSelected(Math.min(results.length - 1, activeIndex + 1))
    } else if (e.key === "ArrowUp" && results.length > 0) {
      e.preventDefault()
      setSelected(Math.max(0, activeIndex - 1))
    } else if (e.key === "Enter" && results.length > 0) {
      e.preventDefault()
      const hit = results[activeIndex]
      if (hit) pickResult(hit)
    } else if (e.key === "Escape" && query !== "") {
      e.preventDefault()
      e.stopPropagation()
      e.nativeEvent.stopImmediatePropagation()
      clearSearch()
    }
  }

  const searchField = (
    <SettingsSearchField
      inputRef={searchRef}
      query={query}
      onChange={(next) => {
        if (query.trim() === "" && next.trim() !== "") beforeLayer()
        setQuery(next)
        setSelected(0)
      }}
      onKeyDown={onSearchKeyDown}
    />
  )

  return (
    <div
      ref={overlayRef}
      className={SETTINGS_OVERLAY}
      onMouseDown={(e) => e.target === e.currentTarget && closeDialog()}
    >
      <dialog
        ref={narrow && !view.drilled ? backPanel(closeDialog) : undefined}
        tabIndex={-1}
        open
        className={SETTINGS_DIALOG}
        aria-label={t("settings.title")}
        data-settings-view={view.drilled ? "section" : "list"}
        data-settings-search={!view.drilled && searching ? "on" : undefined}
        onKeyDown={blurSettingsField}
      >
        {!narrow && (
          <Button
            variant="row"
            className={SETTINGS_CLOSE}
            aria-label={t("dialog.close")}
            title={t("dialog.close")}
            onClick={closeDialog}
          >
            <Mark is="close" />
          </Button>
        )}
        {showList && (
          <SectionList
            current={view.section}
            narrow={narrow}
            searching={searching}
            searchField={searchField}
            phoneResults={
              narrow && searching ? (
                <PhoneSearchResults query={query} results={results} onPick={pickResult} />
              ) : undefined
            }
            back={{
              label: narrowPane.get() === "sidebar" ? workspaceText("narrowBack") : t("dialog.close"),
              onClick: closeDialog,
            }}
            onPick={(id) => {
              if (!searching) beforeLayer()
              clearSearch()
              setView({ section: id, drilled: true })
            }}
            foot={
              narrow && (
                <div className={SETTINGS_USAGE_CARD}>
                  <UsageChips model={model} inset={false} popover={false} />
                </div>
              )
            }
          />
        )}
        {showSection && (
          <div ref={narrow ? backPanel(back) : undefined} className={settingsPageClass(swiping)}>
            {!narrow && searching ? (
              <DesktopSearchResults
                column={SETTINGS_DIALOG_COLUMN}
                query={query}
                results={results}
                selected={activeIndex}
                onSelect={setSelected}
                onPick={pickResult}
                onClear={() => {
                  clearSearch()
                  searchRef.current?.focus()
                }}
              />
            ) : narrow ? (
              <PhoneScreen
                key={view.section}
                title={sectionLabel(view.section)}
                back={{ label: t("settings.title"), onClick: back }}
                scrollRef={scrollRef}
              >
                <p className={SETTINGS_DESC}>{t(`settings.pages.${view.section}`)}</p>
                <div className={`${SETTINGS_BODY} ${staleClass(false)}`}>{BODY[view.section](model)}</div>
              </PhoneScreen>
            ) : (
              <div key={view.section} ref={scrollRef} className={SETTINGS_SCROLL}>
                <div className={SETTINGS_DIALOG_COLUMN}>
                  <header className={SETTINGS_HEAD}>
                    <h1 className={SETTINGS_TITLE}>{sectionLabel(view.section)}</h1>
                    <p className={SETTINGS_DESC}>{t(`settings.pages.${view.section}`)}</p>
                  </header>
                  <div className={`${SETTINGS_BODY} ${staleClass(false)}`}>{BODY[view.section](model)}</div>
                </div>
              </div>
            )}
          </div>
        )}
      </dialog>
    </div>
  )
}
