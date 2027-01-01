import { closeSearchPanel } from "@codemirror/search"
import { runScopeHandlers } from "@codemirror/view"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Icon, type IconName } from "@sma1lboy/rove-ui/icon.tsx"
import { type KeyboardEvent, useState } from "react"
import { t } from "../i18n/index.ts"
import {
  FIND_COUNT,
  FIND_FIELD,
  FIND_HIT,
  FIND_ROW,
  FIND_WORD,
  FIND_WORDS,
  SOURCE_FIND,
} from "../ui/controls/editor.ts"
import { ToolbarSearch } from "../ui/controls/toolbar-search.tsx"
import type { FindPanel } from "./find-panel.ts"
import { useFind } from "./use-find.ts"

const SWITCHES = [
  ["caseSensitive", "Aa", "editor.matchCase"],
  ["wholeWord", "ab", "editor.byWord"],
  ["regexp", ".*", "editor.regexp"],
] as const

export function SourceFind({ panel, folds = false }: { panel: FindPanel; folds?: boolean }) {
  const [more, setMore] = useState(!folds)
  const { view } = panel
  const { query, readOnly, count, at, slow, ready, ask, step, replace } = useFind(panel)
  const none = count === 0
  const said =
    !query.search || !ready
      ? ""
      : slow
        ? t("editor.findSlow")
        : none
          ? t("rich.none")
          : t("rich.count", { at: at ?? "?", all: count })

  const keys = (e: KeyboardEvent<HTMLElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    const field = e.target instanceof HTMLInputElement ? e.target.name : ""
    if (e.key === "Enter" && field) {
      if (field !== "replace") step(!e.shiftKey)
      else replace(false)
    } else if (!runScopeHandlers(view, e.nativeEvent, "search-panel")) return
    e.preventDefault()
    e.stopPropagation()
  }
  const arrow = (icon: IconName, label: string, forward: boolean) => (
    <Button
      variant="icon"
      className={FIND_HIT}
      aria-label={label}
      title={label}
      disabled={none}
      onClick={() => step(forward)}
    >
      <Icon name={icon} />
    </Button>
  )

  return (
    <search
      className={SOURCE_FIND}
      data-align-controls=""
      onKeyDownCapture={keys}
      onMouseDown={(e) => {
        if (e.target instanceof Element && e.target.closest("button")) e.preventDefault()
      }}
    >
      <div className={FIND_ROW}>
        {folds && (
          <Button
            variant="icon"
            className={FIND_HIT}
            aria-label={t("editor.replace")}
            title={t("editor.replace")}
            aria-expanded={more}
            onClick={() => setMore(!more)}
          >
            <Chevron right={!more} />
          </Button>
        )}
        <ToolbarSearch
          className={FIND_WORDS}
          name="search"
          main-field=""
          label={t("editor.find")}
          value={query.search}
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          onChange={(search) => ask({ search })}
        />
        <output className={FIND_COUNT}>{said}</output>
        {arrow("chevron-up", t("rich.previous"), false)}
        {arrow("chevron-down", t("rich.next"), true)}
        <Button
          variant="icon"
          className={FIND_HIT}
          aria-label={t("dialog.close")}
          title={t("dialog.close")}
          onClick={() => closeSearchPanel(view)}
        >
          <Icon name="close" />
        </Button>
      </div>
      <div className={more ? FIND_ROW : "hidden"}>
        {!readOnly && (
          <input
            className={FIND_FIELD}
            name="replace"
            aria-label={t("editor.replaceWith")}
            placeholder={t("editor.replaceWith")}
            value={query.replace}
            onChange={(e) => ask({ replace: e.target.value })}
          />
        )}
        {SWITCHES.map(([kind, mark, label]) => (
          <Button
            key={kind}
            variant={query[kind] ? "iconOn" : "icon"}
            className={`${FIND_HIT} font-mono text-meta`}
            aria-label={t(label)}
            title={t(label)}
            aria-pressed={query[kind]}
            onClick={() => ask({ [kind]: !query[kind] })}
          >
            {mark}
          </Button>
        ))}
        {!readOnly && (
          <>
            <Button variant="pill" className={FIND_WORD} disabled={none} onClick={() => replace(false)}>
              {t("editor.replace")}
            </Button>
            <Button
              variant="pill"
              className={FIND_WORD}
              name="replaceAll"
              aria-label={t("editor.replaceAll")}
              title={t("editor.replaceAll")}
              disabled={none}
              onClick={() => replace(true)}
            >
              {t("editor.all")}
            </Button>
          </>
        )}
      </div>
    </search>
  )
}
