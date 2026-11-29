/** Search field and right-pane / phone results list for the web Settings dialog. */

import { type KeyboardEvent, type RefObject, useEffect, useRef } from "react"
import { ts } from "./settings-copy.ts"
import type { WebSettingHit } from "./settings-search.ts"
import { Button } from "./ui/button.tsx"
import { Chevron } from "./ui/chevron.tsx"
import { PhoneGroup } from "./ui/phone.tsx"
import {
  SETTINGS_BODY,
  SETTINGS_COLUMN,
  SETTINGS_DESC,
  SETTINGS_HEAD,
  SETTINGS_NAME,
  SETTINGS_NAV_CHEVRON,
  SETTINGS_NOTE,
  SETTINGS_OPEN_ROW,
  SETTINGS_RESULTS,
  SETTINGS_RESULT_HEAD,
  SETTINGS_RESULT_PATH,
  SETTINGS_SCROLL,
  SETTINGS_SEARCH_CLEAR,
  SETTINGS_SEARCH_ICON,
  SETTINGS_SEARCH_INPUT,
  SETTINGS_SEARCH_WRAP,
  SETTINGS_STATUS,
  SETTINGS_TEXT_STACK,
  SETTINGS_TITLE,
  settingsResultClass,
} from "./ui/settings.ts"

function SearchGlyph() {
  return (
    <svg className={SETTINGS_SEARCH_ICON} viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
      <circle cx="7" cy="7" r="4.75" strokeWidth="1.4" />
      <path d="M10.5 10.5 14 14" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

export function SettingsSearchField(props: {
  inputRef: RefObject<HTMLInputElement | null>
  query: string
  onChange: (next: string) => void
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void
}) {
  return (
    <div className={SETTINGS_SEARCH_WRAP}>
      <SearchGlyph />
      <input
        ref={props.inputRef}
        type="text"
        role="searchbox"
        className={SETTINGS_SEARCH_INPUT}
        value={props.query}
        placeholder={ts("search.placeholder")}
        aria-label={ts("search.placeholder")}
        spellCheck={false}
        autoComplete="off"
        data-settings-search
        onChange={(e) => props.onChange(e.target.value)}
        onKeyDown={props.onKeyDown}
      />
      {props.query !== "" && (
        <Button
          variant="row"
          className={SETTINGS_SEARCH_CLEAR}
          aria-label={ts("search.clear")}
          title={ts("search.clear")}
          onClick={() => {
            props.onChange("")
            props.inputRef.current?.focus()
          }}
        >
          ×
        </Button>
      )}
    </div>
  )
}

function resultPath(hit: WebSettingHit): string {
  return hit.groupLabel && hit.groupLabel !== hit.sectionLabel
    ? `${hit.sectionLabel} · ${hit.groupLabel}`
    : hit.sectionLabel
}

function resultCountText(count: number): string {
  return count === 1 ? ts("search.countOne") : ts("search.count", { count })
}

/** Desktop right-pane search results view. */
export function DesktopSearchResults(props: {
  query: string
  results: readonly WebSettingHit[]
  selected: number
  onSelect: (index: number) => void
  onPick: (hit: WebSettingHit) => void
  onClear: () => void
}) {
  const listRef = useRef<HTMLDivElement>(null)
  // Keep the keyboard-highlighted result in view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when selection moves
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[data-selected="true"]')?.scrollIntoView({ block: "nearest" })
  }, [props.selected])
  return (
    <div className={SETTINGS_SCROLL}>
      <div className={SETTINGS_COLUMN}>
        <header className={SETTINGS_HEAD}>
          <h1 className={SETTINGS_TITLE}>{ts("search.title")}</h1>
          <p className={SETTINGS_DESC}>{resultCountText(props.results.length)}</p>
        </header>
        <div className={SETTINGS_BODY}>
          {props.results.length === 0 ? (
            <div className="flex flex-col items-start gap-2">
              <p className={SETTINGS_STATUS}>{ts("search.empty", { query: props.query.trim() })}</p>
              <Button variant="action" onClick={props.onClear}>
                {ts("search.clear")}
              </Button>
            </div>
          ) : (
            <div ref={listRef} className={SETTINGS_RESULTS}>
              {props.results.map((hit, i) => {
                const active = i === props.selected
                return (
                  <Button
                    key={`${hit.section}:${hit.id}`}
                    variant="row"
                    aria-current={active ? "true" : undefined}
                    data-selected={active ? "true" : undefined}
                    data-search-result={hit.id}
                    className={settingsResultClass(active)}
                    onMouseEnter={() => props.onSelect(i)}
                    onClick={() => props.onPick(hit)}
                  >
                    <span className={SETTINGS_RESULT_HEAD}>
                      <span className={`${SETTINGS_NAME} truncate`}>{hit.label}</span>
                      <span className={SETTINGS_RESULT_PATH}>{resultPath(hit)}</span>
                    </span>
                    {hit.hint && <span className={`${SETTINGS_NOTE} line-clamp-2`}>{hit.hint}</span>}
                  </Button>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** Phone search results card, rendered in place of section groups under the search box. */
export function PhoneSearchResults(props: {
  query: string
  results: readonly WebSettingHit[]
  onPick: (hit: WebSettingHit) => void
}) {
  if (props.results.length === 0) {
    return <p className={SETTINGS_STATUS}>{ts("search.empty", { query: props.query.trim() })}</p>
  }
  return (
    <PhoneGroup label={resultCountText(props.results.length)}>
      {props.results.map((hit) => (
        <Button
          key={`${hit.section}:${hit.id}`}
          variant="row"
          data-search-result={hit.id}
          className={`${SETTINGS_OPEN_ROW} px-3`}
          onClick={() => props.onPick(hit)}
        >
          <span className={SETTINGS_TEXT_STACK}>
            <span className={`${SETTINGS_NAME} truncate`}>{hit.label}</span>
            <span className={`${SETTINGS_NOTE} truncate`}>
              {hit.hint ? `${resultPath(hit)} · ${hit.hint}` : resultPath(hit)}
            </span>
          </span>
          <Chevron right className={SETTINGS_NAV_CHEVRON} />
        </Button>
      ))}
    </PhoneGroup>
  )
}
