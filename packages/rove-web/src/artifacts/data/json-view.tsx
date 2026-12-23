import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { TOOLBAR_HEIGHT } from "@sma1lboy/rove-ui/recipes.ts"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { useEffect, useMemo, useRef, useState } from "react"
import { t, useLocale } from "../../i18n/index.ts"
import { useNarrow } from "../../shell/layout.ts"
import { Pending } from "../../ui/controls/stale.tsx"
import { PLACEHOLDER_LINE } from "../../ui/controls/text.ts"
import { ToolbarSearch } from "../../ui/controls/toolbar-search.tsx"
import { ARTIFACT_NOTE } from "../../ui/shell/panel.ts"
import type { DataProps } from "./data-view.tsx"
import { useDataWork, useWorked } from "./data-work.ts"
import { type JsonTree, isBranch, placeOf } from "./json-parse.ts"
import { JsonRows } from "./json-rows.tsx"
import { MAX_HITS, carryOpen, firstOpen, fullValue, parentsOf, pathOf, shownRows } from "./json-tree.ts"
import { ValueStrip } from "./value-strip.tsx"

interface Opened {
  readonly tree: JsonTree
  readonly open: Uint8Array
}

const MAX_KEPT = 20
const keptOpen = new Map<string, { readonly version: string; readonly open: Uint8Array }>()

function keepOpen(key: string, version: string, open: Uint8Array): void {
  keptOpen.delete(key)
  keptOpen.set(key, { version, open })
  const oldest = keptOpen.keys().next().value
  if (keptOpen.size > MAX_KEPT && oldest !== undefined) keptOpen.delete(oldest)
}

export function JsonView({ file, viewKey, path, notice }: DataProps) {
  const locale = useLocale()
  const narrow = useNarrow()
  const [query, setQuery] = useState("")
  const [hitAt, setHitAt] = useState(0)
  const [cursor, setCursor] = useState<number | null>(null)
  const work = useDataWork()
  const { parts } = file
  const version = parts && `${parts.version} ${parts.bytes.length}`
  const read = useWorked<JsonTree>(work, version, () => ({
    op: "json",
    path,
    bytes: parts?.bytes ?? new Uint8Array(),
    whole: parts?.whole ?? true,
  }))
  const [state, setState] = useState<Opened | null>(null)
  const tree = read.value
  if (tree && state?.tree !== tree) {
    const kept = keptOpen.get(viewKey)
    const open = state
      ? carryOpen(state.tree, state.open, tree)
      : kept && kept.version === read.key
        ? kept.open
        : firstOpen(tree)
    setState({ tree, open })
    setCursor(null)
  }
  useEffect(() => {
    if (state && read.key) keepOpen(viewKey, read.key, state.open)
  }, [viewKey, read.key, state])

  const findKey = query.trim() === "" || !read.key ? null : JSON.stringify([read.key, query.trim()])
  const found = useWorked<Uint32Array>(work, findKey, () => ({ op: "find", query }))
  const hits = findKey && found.key === findKey ? (found.value ?? null) : null
  const rows = useMemo(() => state && shownRows(state.tree, state.open), [state])

  const show = (node: number) => {
    setCursor(node)
    setState((was) => {
      if (!was) return was
      const closed = parentsOf(was.tree, node).filter((parent) => !was.open[parent])
      if (closed.length === 0) return was
      const open = was.open.slice()
      for (const parent of closed) open[parent] = 1
      return { ...was, open }
    })
  }
  const showRef = useRef(show)
  showRef.current = show
  useEffect(() => {
    setHitAt(0)
    if (hits && hits.length > 0) showRef.current(hits[0] as number)
  }, [hits])

  if (read.error) return <ErrorLine className="mx-2.5 my-3">{read.error}</ErrorLine>
  if (!state || !rows) return <Pending rows={8} className="px-3 py-2" />
  const { tree: shown, open } = state
  const setAll = (on: boolean) => {
    const next = new Uint8Array(open.length)
    if (on) for (let node = 0; node < next.length; node++) next[node] = isBranch(shown, node) ? 1 : 0
    else if (next.length > 0) next[0] = 1
    setState({ tree: shown, open: next })
    setCursor(null)
  }
  const toggle = (node: number, to = !open[node]) => {
    const next = open.slice()
    next[node] = to ? 1 : 0
    setState({ tree: shown, open: next })
  }
  const step = (by: number) => {
    if (!hits || hits.length === 0) return
    const next = (hitAt + by + hits.length) % hits.length
    setHitAt(next)
    show(hits[next] as number)
  }
  const fault = shown.fault && { ...placeOf(shown.text, shown.fault.at), problem: shown.fault.problem }
  const picked = cursor !== null && cursor < shown.kinds.length ? cursor : null

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex flex-none items-center gap-2 px-3 py-1.5" data-align-controls>
        <ToolbarSearch
          className="min-w-0 flex-1"
          label={t("dataView.searchTree")}
          value={query}
          onChange={setQuery}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return
            e.preventDefault()
            step(e.shiftKey ? -1 : 1)
          }}
        />
        {hits && (
          <span className="flex-none font-sans text-meta text-subtle-foreground tabular-nums" aria-live="polite">
            {hits.length === 0
              ? t("dataView.noHits")
              : `${(hitAt + 1).toLocaleString(locale)} / ${hits.length.toLocaleString(locale)}${hits.length === MAX_HITS ? "+" : ""}`}
          </span>
        )}
        <span className="flex flex-none">
          {hits && hits.length > 1 && (
            <>
              <Button
                variant="icon"
                className={TOOLBAR_HEIGHT}
                aria-label={t("dataView.previous")}
                title={t("dataView.previous")}
                onClick={() => step(-1)}
              >
                <Icon name="chevron-up" />
              </Button>
              <Button
                variant="icon"
                className={TOOLBAR_HEIGHT}
                aria-label={t("dataView.next")}
                title={t("dataView.next")}
                onClick={() => step(1)}
              >
                <Icon name="chevron-down" />
              </Button>
            </>
          )}
          <Button
            variant="icon"
            className={TOOLBAR_HEIGHT}
            aria-label={t("dataView.openAll")}
            title={t("dataView.openAll")}
            onClick={() => setAll(true)}
          >
            <Icon name="expand" />
          </Button>
          <Button
            variant="icon"
            className={TOOLBAR_HEIGHT}
            aria-label={t("dataView.closeAll")}
            title={t("dataView.closeAll")}
            onClick={() => setAll(false)}
          >
            <Icon name="collapse" />
          </Button>
        </span>
      </div>
      {notice}
      {fault && shown.kinds.length > 0 && (
        <p className={ARTIFACT_NOTE}>
          {t("dataView.fault", {
            line: fault.line,
            column: fault.column,
            problem: t(`dataView.problem.${fault.problem}`),
          })}
        </p>
      )}
      {shown.brokenLines > 0 && (
        <p className={ARTIFACT_NOTE}>
          {t(shown.brokenLines === 1 ? "dataView.brokenLinesOne" : "dataView.brokenLines", {
            count: shown.brokenLines.toLocaleString(locale),
          })}
        </p>
      )}
      {shown.kinds.length === 0 ? (
        <p className={PLACEHOLDER_LINE}>
          {t(shown.text.trim() === "" ? "dataView.empty" : "dataView.notJson", {
            line: fault?.line ?? 1,
            column: fault?.column ?? 1,
          })}
        </p>
      ) : (
        <div
          className={`flex min-h-0 min-w-0 flex-1 flex-col ${staleClass(read.pending)}`}
          aria-busy={read.pending || undefined}
        >
          <JsonRows
            tree={shown}
            rows={rows}
            open={open}
            query={query}
            rowHeight={narrow ? 36 : 24}
            viewKey={viewKey}
            cursor={picked}
            onCursor={setCursor}
            onToggle={toggle}
          />
        </div>
      )}
      {picked !== null && (
        <ValueStrip
          key={picked}
          label={pathOf(shown, picked)}
          copyLabel={t("dataView.copyPath")}
          value={() => fullValue(shown, picked)}
          body={isBranch(shown, picked) ? null : fullValue(shown, picked)}
          onClose={() => setCursor(null)}
        />
      )}
    </div>
  )
}
