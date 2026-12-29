import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { PhoneGroup } from "@sma1lboy/rove-ui/phone.tsx"
import { SETTINGS_NAME, SETTINGS_NOTE } from "@sma1lboy/rove-ui/settings-recipes.ts"
import { useEffect, useRef } from "react"
import {
  SETTINGS_BODY,
  SETTINGS_COLUMN,
  SETTINGS_DESC,
  SETTINGS_HEAD,
  SETTINGS_NAV_CHEVRON,
  SETTINGS_OPEN_ROW,
  SETTINGS_RESULTS,
  SETTINGS_RESULT_HEAD,
  SETTINGS_RESULT_PATH,
  SETTINGS_SCROLL,
  SETTINGS_STATUS,
  SETTINGS_TEXT_STACK,
  SETTINGS_TITLE,
  settingsResultClass,
} from "../ui/pages/settings.ts"
import { ts } from "./settings-copy.ts"
import type { WebSettingHit } from "./settings-search.ts"

function resultPath(hit: WebSettingHit): string {
  return hit.groupLabel && hit.groupLabel !== hit.sectionLabel
    ? `${hit.sectionLabel} · ${hit.groupLabel}`
    : hit.sectionLabel
}

function resultCountText(count: number): string {
  return count === 1 ? ts("search.countOne") : ts("search.count", { count })
}

export function DesktopSearchResults(props: {
  query: string
  results: readonly WebSettingHit[]
  selected: number
  onSelect: (index: number) => void
  onPick: (hit: WebSettingHit) => void
  onClear: () => void
  column?: string
}) {
  const listRef = useRef<HTMLDivElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when selection moves
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[data-selected="true"]')?.scrollIntoView({ block: "nearest" })
  }, [props.selected])
  return (
    <div className={SETTINGS_SCROLL}>
      <div className={props.column ?? SETTINGS_COLUMN}>
        <header className={SETTINGS_HEAD}>
          <h1 className={SETTINGS_TITLE}>{ts("search.title")}</h1>
          <p className={SETTINGS_DESC}>{resultCountText(props.results.length)}</p>
        </header>
        <div className={SETTINGS_BODY}>
          {props.results.length === 0 ? (
            <div className="flex flex-col items-start gap-2">
              <p className={SETTINGS_STATUS}>{ts("search.empty", { query: props.query.trim() })}</p>
              <Button onClick={props.onClear}>{ts("search.clear")}</Button>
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
          className={`${SETTINGS_OPEN_ROW} px-4`}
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
