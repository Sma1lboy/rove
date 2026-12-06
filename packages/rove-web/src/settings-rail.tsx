import { IconChevronLeft, IconSearch } from "@tabler/icons-react"
import { type KeyboardEvent as ReactKeyboardEvent, Suspense, useEffect, useRef } from "react"
import { t, useLocale } from "./i18n/index.ts"
import { SettingsPaneBody, SettingsSearchPane } from "./lazy-views.tsx"
import type { AppModel } from "./model.ts"
import { ts, tt } from "./settings-copy.ts"
import { sectionLabel } from "./settings-label.ts"
import { clearSettingsSearch, runSettingsSearchKey, setSettingsQuery, settingsSearch } from "./settings-rail-state.ts"
import { SECTION_GROUPS, type SettingsSection } from "./settings-sections.ts"
import { useStore } from "./store.ts"
import { type PageId, dialog, menu, page, settingsAt } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { Mark } from "./ui/glyph.tsx"
import {
  SETTINGS_BODY,
  SETTINGS_CARD,
  SETTINGS_COLUMN,
  SETTINGS_DESC,
  SETTINGS_HEAD,
  SETTINGS_NAV_GROUP,
  SETTINGS_NAV_LABEL,
  SETTINGS_NAV_TITLE,
  SETTINGS_NAV_TOP,
  SETTINGS_PAGE_PANE,
  SETTINGS_RAIL_BACK,
  SETTINGS_RAIL_BACK_MARK,
  SETTINGS_RAIL_HEAD,
  SETTINGS_RAIL_NAV,
  SETTINGS_SCROLL,
  SETTINGS_SEARCH_CLEAR,
  SETTINGS_SEARCH_ICON,
  SETTINGS_SEARCH_INPUT,
  SETTINGS_SEARCH_WRAP,
  SETTINGS_TITLE,
  settingsNavItemClass,
} from "./ui/settings.ts"

function backLabel(openPage: PageId | null): string {
  if (!openPage || openPage === "sessions") return t("settings.back")
  const name: Record<Exclude<PageId, "sessions">, string> = {
    kanban: tt("nav.kanban"),
    routines: tt("nav.automations"),
    issues: tt("nav.issues"),
    mods: tt("nav.mods"),
    connectors: t("settings.sections.connectors"),
    usage: t("usage.title"),
    compare: t("compare.title"),
    update: t("rail.update"),
    worktrees: t("settings.general.groupFiles"),
  }
  return t("settings.backTo", { page: name[openPage] })
}

export function blurSettingsField(e: ReactKeyboardEvent<HTMLElement>): void {
  const field = e.target
  if (e.key === "Escape" && (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) {
    field.blur()
    e.stopPropagation()
    e.nativeEvent.stopImmediatePropagation()
  }
}

export function SettingsRail({ section, onClose }: { section: SettingsSection; onClose: () => void }) {
  useLocale()
  const openPage = useStore(page)
  const { query } = useStore(settingsSearch)
  const searchRef = useRef<HTMLInputElement>(null)
  const searching = query.trim() !== ""

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || dialog.get() || menu.get()) return
      if (e.key === "Escape") {
        e.preventDefault()
        if (settingsSearch.get().query.trim() !== "") clearSettingsSearch()
        else onClose()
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
  }, [onClose])

  const onSearchKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if ((e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter") && runSettingsSearchKey(e.key)) {
      e.preventDefault()
      return
    }
    if (e.key === "Escape" && query !== "") {
      e.preventDefault()
      e.stopPropagation()
      e.nativeEvent.stopImmediatePropagation()
      clearSettingsSearch()
    }
  }

  return (
    <>
      <div className={SETTINGS_RAIL_HEAD}>
        <Button variant="row" className={SETTINGS_RAIL_BACK} onClick={onClose}>
          <IconChevronLeft className={SETTINGS_RAIL_BACK_MARK} aria-hidden="true" />
          <span className="truncate">{backLabel(openPage)}</span>
        </Button>
      </div>
      <div className={SETTINGS_RAIL_NAV}>
        <div className={SETTINGS_NAV_TOP}>
          <h1 className={SETTINGS_NAV_TITLE}>{t("settings.title")}</h1>
          <div className={SETTINGS_SEARCH_WRAP}>
            <IconSearch className={SETTINGS_SEARCH_ICON} aria-hidden="true" />
            <input
              ref={searchRef}
              type="text"
              role="searchbox"
              className={SETTINGS_SEARCH_INPUT}
              value={query}
              placeholder={ts("search.placeholder")}
              aria-label={ts("search.placeholder")}
              spellCheck={false}
              autoComplete="off"
              data-settings-search
              onChange={(e) => setSettingsQuery(e.target.value)}
              onKeyDown={onSearchKeyDown}
            />
            {query !== "" && (
              <Button
                variant="row"
                className={SETTINGS_SEARCH_CLEAR}
                aria-label={ts("search.clear")}
                title={ts("search.clear")}
                onClick={() => {
                  clearSettingsSearch()
                  searchRef.current?.focus()
                }}
              >
                <Mark is="close" />
              </Button>
            )}
          </div>
        </div>
        {SECTION_GROUPS.map((group) => (
          <div key={group.id} className={SETTINGS_NAV_GROUP}>
            <p className={SETTINGS_NAV_LABEL}>{t(`settings.groups.${group.id}`)}</p>
            <div className={SETTINGS_CARD}>
              {group.sections.map((id) => {
                const active = !searching && section === id
                return (
                  <Button
                    key={id}
                    variant="row"
                    data-section={id}
                    className={settingsNavItemClass(active)}
                    aria-current={active ? "page" : undefined}
                    onClick={() => {
                      clearSettingsSearch()
                      settingsAt.set({ section: id })
                    }}
                  >
                    {sectionLabel(id)}
                  </Button>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

export function SettingsWorkspacePane({
  model,
  section,
  focus,
}: { model: AppModel; section: SettingsSection; focus?: string }) {
  useLocale()
  const { query } = useStore(settingsSearch)
  const scrollRef = useRef<HTMLDivElement>(null)
  const searching = query.trim() !== ""

  return (
    <div className={SETTINGS_PAGE_PANE} onKeyDown={blurSettingsField}>
      {searching ? (
        <Suspense fallback={null}>
          <SettingsSearchPane model={model} />
        </Suspense>
      ) : (
        <div key={section} ref={scrollRef} className={SETTINGS_SCROLL}>
          <div className={SETTINGS_COLUMN}>
            <header className={SETTINGS_HEAD}>
              <h1 className={SETTINGS_TITLE}>{sectionLabel(section)}</h1>
              <p className={SETTINGS_DESC}>{t(`settings.pages.${section}`)}</p>
            </header>
            <div className={SETTINGS_BODY}>
              <Suspense fallback={null}>
                <SettingsPaneBody model={model} section={section} focus={focus} scrollRef={scrollRef} />
              </Suspense>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
