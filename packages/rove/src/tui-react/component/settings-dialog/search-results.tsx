/** @jsxImportSource @opentui/react */
/**
 * Search bar and right-column search results for the TUI Settings page.
 */

import { type BoxRenderable, TextAttributes } from "@opentui/core"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { INPUT_SCROLL } from "../../ui/input-scroll"
import type { TuiSettingHit } from "./search-catalog"

function countText(count: number, t: ReturnType<typeof useT>): string {
  return count === 1 ? t("settings.search.countOne") : t("settings.search.count", { count })
}

export function SettingsSearchBar(props: {
  active: boolean
  query: string
  onOpen: () => void
  onInput: (next: string) => void
}) {
  const { theme } = useTheme()
  const t = useT()
  if (!props.active) {
    return (
      <box flexDirection="row" onMouseUp={props.onOpen}>
        <text fg={theme.textMuted}>{t("settings.search.hint")}</text>
      </box>
    )
  }
  return (
    <box flexDirection="row" gap={1} alignItems="center">
      <text fg={theme.accent} attributes={TextAttributes.BOLD}>
        /
      </text>
      <box flexGrow={1} flexShrink={1}>
        <input
          {...INPUT_SCROLL}
          focused
          value={props.query}
          placeholder={t("settings.search.placeholder")}
          onInput={props.onInput}
        />
      </box>
    </box>
  )
}

function resultPath(hit: TuiSettingHit): string {
  return hit.groupLabel && hit.groupLabel !== hit.sectionLabel
    ? `${hit.sectionLabel} › ${hit.groupLabel}`
    : hit.sectionLabel
}

export function SettingsSearchResults(props: {
  query: string
  results: readonly TuiSettingHit[]
  cursor: number
  rowRef: (row: number) => (r: BoxRenderable | null) => (() => void) | undefined
  onPick: (hit: TuiSettingHit) => void
}) {
  const { theme } = useTheme()
  const t = useT()
  const trimmed = props.query.trim()
  return (
    <box flexDirection="column" gap={1}>
      <box flexDirection="row" justifyContent="space-between" gap={2}>
        <text fg={theme.text} attributes={TextAttributes.BOLD}>
          {t("settings.search.title")}
        </text>
        <text fg={theme.textMuted} wrapMode="none">
          {countText(props.results.length, t)}
        </text>
      </box>
      {props.results.length === 0 ? (
        <box flexDirection="column" gap={0}>
          <text fg={theme.textMuted}>{t("settings.search.empty", { query: trimmed })}</text>
          <text fg={theme.textMuted} attributes={TextAttributes.DIM}>
            {t("settings.search.emptyHint")}
          </text>
        </box>
      ) : (
        <box flexDirection="column" gap={0}>
          {props.results.map((hit, i) => {
            const selected = i === props.cursor
            const path = resultPath(hit)
            return (
              <box
                key={`${hit.section}:${hit.id || i}`}
                ref={props.rowRef(i)}
                flexDirection="column"
                paddingLeft={1}
                paddingRight={1}
                backgroundColor={selected ? theme.primary : undefined}
                onMouseUp={() => props.onPick(hit)}
              >
                <box flexDirection="row" justifyContent="space-between" gap={2} overflow="hidden">
                  <text
                    fg={selected ? theme.selectedListItemText : theme.text}
                    attributes={selected ? TextAttributes.BOLD : undefined}
                    wrapMode="none"
                    flexShrink={1}
                  >
                    {hit.label}
                  </text>
                  <text
                    fg={selected ? theme.selectedListItemText : theme.textMuted}
                    attributes={selected ? undefined : TextAttributes.DIM}
                    wrapMode="none"
                  >
                    {path}
                  </text>
                </box>
                {hit.hint ? (
                  <text fg={selected ? theme.selectedListItemText : theme.textMuted} wrapMode="none" overflow="hidden">
                    {hit.hint}
                  </text>
                ) : null}
              </box>
            )
          })}
        </box>
      )}
    </box>
  )
}
