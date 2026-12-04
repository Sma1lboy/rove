import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { backPanel, backSwiping } from "./back-swipe.ts"
import { t, useLocale } from "./i18n/index.ts"
import { workspaceText } from "./keymap-text.ts"
import { isNarrow, narrowPane, useNarrow } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { lastReply, requestRemembered } from "./remembered.ts"
import { AboutSection } from "./settings-about.tsx"
import { AppearanceSection } from "./settings-appearance.tsx"
import { DevSection } from "./settings-dev.tsx"
import { EnginesSection } from "./settings-engines.tsx"
import { FeedbackSection } from "./settings-feedback.tsx"
import { GeneralSection } from "./settings-general.tsx"
import { SectionIcon } from "./settings-icons.tsx"
import { KeysSection } from "./settings-keys.tsx"
import { NotificationsSection } from "./settings-notifications.tsx"
import { RoutingSection } from "./settings-routing.tsx"
import { DesktopSearchResults, PhoneSearchResults, SettingsSearchField } from "./settings-search-results.tsx"
import { type SearchEngineItem, type WebSettingHit, searchWebSettings, sectionLabel } from "./settings-search.ts"
import {
  FIRST_SECTION,
  SECTION_GROUPS,
  type SettingsSection,
  type SettingsView,
  backFrom,
  initialView,
} from "./settings-sections.ts"
import { useStore } from "./store.ts"
import { useActiveThemePackage } from "./theme-package/runtime.ts"
import { closeDialog, dialog, launchFocus, menu, newSession, page, settingsAt } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { Chevron } from "./ui/chevron.tsx"
import { Mark } from "./ui/glyph.tsx"
import { PHONE_LIST, PHONE_ROW, PhoneBar, PhoneGroup, PhoneTitle } from "./ui/phone.tsx"
import { RAIL } from "./ui/rail.ts"
import {
  SETTINGS_BODY,
  SETTINGS_CARD,
  SETTINGS_CLOSE,
  SETTINGS_COLUMN,
  SETTINGS_DESC,
  SETTINGS_DIALOG,
  SETTINGS_HEAD,
  SETTINGS_NAV,
  SETTINGS_NAV_CHEVRON,
  SETTINGS_NAV_GROUP,
  SETTINGS_NAV_LABEL,
  SETTINGS_NAV_TITLE,
  SETTINGS_NAV_TOP,
  SETTINGS_OVERLAY,
  SETTINGS_PAGE_PANE,
  SETTINGS_RAIL_BACK,
  SETTINGS_RAIL_BACK_MARK,
  SETTINGS_RAIL_NAV,
  SETTINGS_SCROLL,
  SETTINGS_TITLE,
  SETTINGS_USAGE_CARD,
  settingsNavItemClass,
  settingsPageClass,
} from "./ui/settings.ts"
import { WORKSPACE, WORKSPACE_FRAME } from "./ui/shell.ts"
import { tpPaneCardClass } from "./ui/theme-package.ts"
import { UsageChips } from "./usage-view.tsx"
import { VoiceSection } from "./voice/settings-voice.tsx"

const BODY: Record<SettingsSection, (model: AppModel) => ReactNode> = {
  general: (m) => <GeneralSection model={m} />,
  appearance: (m) => <AppearanceSection model={m} />,
  notifications: (m) => <NotificationsSection model={m} />,
  keys: (m) => <KeysSection model={m} />,
  engines: (m) => <EnginesSection model={m} />,
  autoRouting: (m) => <RoutingSection client={m.client} />,
  voice: (m) => <VoiceSection client={m.client} />,
  about: (m) => <AboutSection client={m.client} />,
  feedback: (m) => <FeedbackSection model={m} />,
  dev: (m) => <DevSection client={m.client} />,
}

const FLASH_DURATION_MS = 1800
const FLASH_WAIT_MS = 4000

type EnginesListReply = { engines?: readonly { readonly id: string; readonly name?: string }[] }

function toSearchEngines(reply: EnginesListReply | undefined): SearchEngineItem[] {
  return (reply?.engines ?? []).map((e) => ({ id: e.id, name: e.name ?? e.id }))
}

function SectionList(props: {
  current: SettingsSection
  narrow: boolean
  rail?: boolean
  searching: boolean
  searchField: ReactNode
  phoneResults?: ReactNode
  onPick: (id: SettingsSection) => void
  foot?: ReactNode
}) {
  if (props.narrow)
    return (
      <nav className={PHONE_LIST} aria-label={t("settings.title")}>
        <PhoneTitle>{t("settings.title")}</PhoneTitle>
        {props.searchField}
        {props.searching ? (
          props.phoneResults
        ) : (
          <>
            {SECTION_GROUPS.map((group) => (
              <PhoneGroup key={group.id} label={t(`settings.groups.${group.id}`)}>
                {group.sections.map((id) => (
                  <Button
                    key={id}
                    variant="row"
                    className={PHONE_ROW}
                    data-section={id}
                    onClick={() => props.onPick(id)}
                  >
                    <SectionIcon id={id} />
                    {sectionLabel(id)}
                    <Chevron right className={SETTINGS_NAV_CHEVRON} />
                  </Button>
                ))}
              </PhoneGroup>
            ))}
            {props.foot}
          </>
        )}
      </nav>
    )
  return (
    <nav className={props.rail ? SETTINGS_RAIL_NAV : SETTINGS_NAV} aria-label={t("settings.title")}>
      <div className={SETTINGS_NAV_TOP}>
        <h1 className={SETTINGS_NAV_TITLE}>{t("settings.title")}</h1>
        {props.searchField}
      </div>
      {SECTION_GROUPS.map((group) => (
        <div key={group.id} className={SETTINGS_NAV_GROUP}>
          <p className={SETTINGS_NAV_LABEL}>{t(`settings.groups.${group.id}`)}</p>
          <div className={SETTINGS_CARD}>
            {group.sections.map((id) => {
              const active = !props.searching && props.current === id
              return (
                <Button
                  key={id}
                  variant="row"
                  data-section={id}
                  className={settingsNavItemClass(active)}
                  aria-current={active ? "page" : undefined}
                  onClick={() => props.onPick(id)}
                >
                  {sectionLabel(id)}
                </Button>
              )
            })}
          </div>
        </div>
      ))}
    </nav>
  )
}

export function openSettings(model: AppModel, section?: SettingsSection, focus?: string): void {
  if (isNarrow()) dialog.set(<SettingsDialog model={model} section={section} focus={focus} />)
  else settingsAt.set({ section: section ?? settingsAt.get()?.section ?? FIRST_SECTION, focus })
}

export function SettingsPage({ model }: { model: AppModel }) {
  return <SettingsDialog model={model} asPage />
}

export function SettingsDialog({
  model,
  section: opening,
  focus,
  asPage = false,
}: { model: AppModel; section?: SettingsSection; focus?: string; asPage?: boolean }) {
  const locale = useLocale()
  const at = useStore(settingsAt)
  const [drilledView, setDrilledView] = useState(() => initialView(opening))
  const view = asPage && at ? { section: at.section, drilled: true } : drilledView
  const setView = (next: SettingsView) => (asPage ? settingsAt.set({ section: next.section }) : setDrilledView(next))
  const close = asPage ? () => settingsAt.set(null) : closeDialog
  const pack = useActiveThemePackage()
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState(0)
  const [highlight, setHighlight] = useState<{ section: SettingsSection; id: string; seq: number } | null>(() =>
    opening && focus ? { section: opening, id: focus, seq: 1 } : null,
  )
  useEffect(() => {
    if (asPage && at?.focus)
      setHighlight((prev) => ({ section: at.section, id: at.focus ?? "", seq: (prev?.seq ?? 0) + 1 }))
  }, [asPage, at])
  useEffect(() => {
    if (!asPage) return
    const leave = () => settingsAt.set(null)
    const offs = [
      model.selection.subscribe(() => {
        page.set(null)
        newSession.set(null)
        launchFocus.set(null)
        leave()
      }),
      page.subscribe(leave),
      newSession.subscribe(leave),
    ]
    return () => {
      for (const off of offs) off()
    }
  }, [asPage, model])
  const [engines, setEngines] = useState<SearchEngineItem[]>(() =>
    toSearchEngines(lastReply<EnginesListReply>(model.client, "engines.list")),
  )
  const searchRef = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const narrow = useNarrow()

  useEffect(() => {
    let live = true
    requestRemembered<EnginesListReply>(model.client, "engines.list").then(
      (reply) => {
        if (live) setEngines(toSearchEngines(reply))
      },
      () => {},
    )
    return () => {
      live = false
    }
  }, [model.client])

  const searching = query.trim() !== ""
  // biome-ignore lint/correctness/useExhaustiveDependencies: locale change refreshes localized labels/hints
  const results = useMemo(() => searchWebSettings(query, engines), [query, engines, locale])
  const activeIndex = Math.min(selected, Math.max(0, results.length - 1))

  const clearSearch = () => {
    setQuery("")
    setSelected(0)
  }

  const pickResult = (hit: WebSettingHit) => {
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
    else close()
  }

  useEffect(() => {
    const dialog = document.querySelector<HTMLElement>(".dialog")
    if (dialog && !dialog.contains(document.activeElement)) dialog.focus()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || (asPage && (dialog.get() || menu.get()))) return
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

  useEffect(() => {
    if (!highlight || !showSection || searching || highlight.section !== view.section) return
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
  }, [highlight, showSection, searching, view.section])

  const onSearchKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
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
        setQuery(next)
        setSelected(0)
      }}
      onKeyDown={onSearchKeyDown}
    />
  )

  const blurField = (e: ReactKeyboardEvent<HTMLElement>) => {
    const field = e.target
    if (e.key === "Escape" && (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) {
      field.blur()
      e.stopPropagation()
      e.nativeEvent.stopImmediatePropagation()
    }
  }

  if (asPage)
    return (
      <>
        <div
          data-tp-region="rail"
          className={`${RAIL} ${tpPaneCardClass(pack?.manifest.layout?.frame)}`}
          onKeyDown={blurField}
        >
          <Button variant="row" className={SETTINGS_RAIL_BACK} onClick={close}>
            <Chevron className={SETTINGS_RAIL_BACK_MARK} />
            {t("settings.back")}
          </Button>
          <SectionList
            rail
            current={view.section}
            narrow={false}
            searching={searching}
            searchField={searchField}
            onPick={(id) => {
              clearSearch()
              setView({ section: id, drilled: true })
            }}
          />
        </div>
        <main data-tp-region="workspace" className={`${WORKSPACE} ${WORKSPACE_FRAME}`} onKeyDown={blurField}>
          <div className={SETTINGS_PAGE_PANE}>
            {searching ? (
              <DesktopSearchResults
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
            ) : (
              <div key={view.section} ref={scrollRef} className={SETTINGS_SCROLL}>
                <div className={SETTINGS_COLUMN}>
                  <header className={SETTINGS_HEAD}>
                    <h1 className={SETTINGS_TITLE}>{sectionLabel(view.section)}</h1>
                    <p className={SETTINGS_DESC}>{t(`settings.pages.${view.section}`)}</p>
                  </header>
                  <div className={SETTINGS_BODY}>{BODY[view.section](model)}</div>
                </div>
              </div>
            )}
          </div>
        </main>
      </>
    )

  return (
    <div className={SETTINGS_OVERLAY} onMouseDown={(e) => e.target === e.currentTarget && closeDialog()}>
      <dialog
        ref={narrow && !view.drilled ? backPanel(closeDialog) : undefined}
        tabIndex={-1}
        open
        className={SETTINGS_DIALOG}
        aria-label={t("settings.title")}
        onKeyDown={blurField}
      >
        {narrow ? (
          showList && (
            <PhoneBar
              frame="screen"
              back={{
                label: narrowPane.get() === "sidebar" ? workspaceText("narrowBack") : t("dialog.close"),
                onClick: closeDialog,
              }}
            />
          )
        ) : (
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
            onPick={(id) => {
              clearSearch()
              setView({ section: id, drilled: true })
            }}
            foot={
              narrow && (
                <div className={SETTINGS_USAGE_CARD}>
                  <UsageChips client={model.client} inset={false} />
                </div>
              )
            }
          />
        )}
        {showSection && (
          <div ref={narrow ? backPanel(back) : undefined} className={settingsPageClass(swiping)}>
            {narrow && (
              <PhoneBar
                frame="screen"
                back={{ label: t("settings.title"), onClick: back }}
                title={sectionLabel(view.section)}
                titleKind="heading"
              />
            )}
            {!narrow && searching ? (
              <DesktopSearchResults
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
            ) : (
              <div key={view.section} ref={scrollRef} className={SETTINGS_SCROLL}>
                <div className={SETTINGS_COLUMN}>
                  <header className={SETTINGS_HEAD}>
                    {!narrow && <h1 className={SETTINGS_TITLE}>{sectionLabel(view.section)}</h1>}
                    <p className={SETTINGS_DESC}>{t(`settings.pages.${view.section}`)}</p>
                  </header>
                  <div className={SETTINGS_BODY}>{BODY[view.section](model)}</div>
                </div>
              </div>
            )}
          </div>
        )}
      </dialog>
    </div>
  )
}
