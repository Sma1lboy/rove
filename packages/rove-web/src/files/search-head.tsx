import { SEARCH_FILE_MAX_MB } from "@sma1lboy/rove-core/lib/pure/files/text-search-result.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { ToolbarSearch } from "@sma1lboy/rove-ui/toolbar-search.tsx"
import { useEffect, useRef } from "react"
import { t } from "../i18n/index.ts"
import { useRow } from "../lib/every-row.ts"
import { everyVisible } from "../lib/every-visible.ts"
import type { AppModel } from "../model.ts"
import { codeHost } from "../review/code-home.ts"
import { useStore } from "../store.ts"
import { HINT } from "../ui/controls/text.ts"
import { PANE_INSET, PANE_SEARCH, PaneTools } from "../ui/shell/pane.tsx"
import { savedFiles } from "./file-source.ts"
import { QuickOpenButton, openFolderPick } from "./quick-open.tsx"
import { searchAsked } from "./search-asked.ts"
import {
  askSearch,
  countHits,
  editSearch,
  refreshSearch,
  resumeSearch,
  retrySearch,
  stopSearch,
  useTextSearch,
} from "./text-search.ts"

const EVERY_MS = 3_000
const FAR_EVERY_MS = 30_000
const OPTIONS = ["matchCase", "wholeWord", "regex"] as const

function SearchStatus({ model, taskId }: { model: AppModel; taskId: string }) {
  const search = useTextSearch(taskId)
  const { state, end, files, stale } = search
  if (state === "running")
    return (
      <>
        {t("find.soFar", { count: (stale ? 0 : countHits(files)).toLocaleString() })}
        <Button variant="link" onClick={() => stopSearch(model.client, taskId)}>
          {t("find.stop")}
        </Button>
      </>
    )
  if (state !== "done" || !end) return null
  if (search.error)
    return (
      <>
        {t("find.unfinished", { count: end.matches.toLocaleString() })}
        <Button variant="link" onClick={() => retrySearch(model.client, taskId)}>
          {t("find.again")}
        </Button>
      </>
    )
  const { tooLarge = 0 } = end
  const large = tooLarge > 0 && (
    <span data-search-too-large="">
      {t(tooLarge === 1 ? "find.tooLargeOne" : "find.tooLarge", { count: tooLarge, max: SEARCH_FILE_MAX_MB })}
    </span>
  )
  if (end.matches === 0 && !end.stopped && !end.timedOut)
    return (
      <>
        {t("find.noMatches")}
        {large}
      </>
    )
  const cut = end.stopped ? "stopped" : end.timedOut ? "timedOut" : end.truncated ? "truncated" : null
  return (
    <>
      {t(end.matches === 1 ? "find.match" : "find.matches", { count: end.matches.toLocaleString() })}{" "}
      {t(end.files === 1 ? "find.inFile" : "find.inFiles", { files: end.files.toLocaleString() })}
      {cut && <span className="text-warning">{t(`find.${cut}`)}</span>}
      {large}
    </>
  )
}

export function SearchHead({ model, taskId, onLeave }: { model: AppModel; taskId: string; onLeave: () => void }) {
  const search = useTextSearch(taskId)
  const asked = useStore(searchAsked)
  const input = useRef<HTMLInputElement>(null)
  const { client } = model
  const active = search.query !== ""
  const folded = search.files.length > 0 && search.files.every(({ path }) => search.closed.has(path))

  const row = useRow(model, taskId)
  const far = row !== undefined && (codeHost(row) !== undefined || row.repo.startsWith("ssh://"))
  const changes = JSON.stringify(row?.changes ?? null)
  const saved = useStore(savedFiles)

  useEffect(() => resumeSearch(client, taskId), [client, taskId])
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change or a save in the session is what asks again
  useEffect(() => refreshSearch(client, taskId, true), [client, taskId, changes, saved])
  useEffect(
    () =>
      everyVisible(far ? FAR_EVERY_MS : EVERY_MS, () => {
        if (input.current?.offsetParent) refreshSearch(client, taskId, false)
      }),
    [client, taskId, far],
  )
  useEffect(() => {
    if (asked !== taskId) return
    searchAsked.set(null)
    input.current?.focus()
    input.current?.select()
  }, [asked, taskId])

  return (
    <div className="flex-none pb-2">
      <div className="flex items-center">
        <ToolbarSearch
          ref={input}
          className={`min-w-0 flex-1 ${PANE_SEARCH}`}
          data-align-left="pane-text"
          label={t("find.searchText")}
          clearLabel={t("find.clear")}
          value={search.query}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(query) => askSearch(client, taskId, { query })}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return
            e.preventDefault()
            e.stopPropagation()
            if (active) askSearch(client, taskId, { query: "" })
            else onLeave()
          }}
        />
      </div>
      <Fold open={active}>
        <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 pt-1.5 ${PANE_INSET}`}>
          {OPTIONS.map((option) => (
            <Button
              key={option}
              variant="pill"
              className="touch:min-h-9"
              aria-current={search[option]}
              aria-pressed={search[option]}
              onClick={() => askSearch(client, taskId, { [option]: !search[option] })}
            >
              {t(`find.${option}`)}
            </Button>
          ))}
          <Button
            variant="pill"
            className="max-w-full touch:min-h-9"
            aria-current={search.dir !== null}
            title={search.dir ?? undefined}
            onClick={() => openFolderPick(model, taskId, (dir) => askSearch(client, taskId, { dir }))}
          >
            <Icon name="folder" size="xs" />
            <span className="max-w-40 truncate">
              {search.dir?.split("/").pop() || search.dir || t("find.thisSession")}
            </span>
          </Button>
        </div>
        <div className="flex items-center">
          <p
            className={`${HINT} m-0 flex min-h-6 min-w-0 flex-1 flex-wrap items-center gap-x-2 ${PANE_INSET}`}
            aria-live="polite"
          >
            <SearchStatus model={model} taskId={taskId} />
          </p>
          {active && (
            <PaneTools>
              {search.files.length > 1 && (
                <Button
                  variant="icon"
                  title={t(folded ? "find.unfoldAll" : "find.foldAll")}
                  aria-label={t(folded ? "find.unfoldAll" : "find.foldAll")}
                  data-fold-results=""
                  onClick={() =>
                    editSearch(taskId, {
                      closed: new Set(folded ? [] : search.files.map(({ path }) => path)),
                      cursor: 0,
                    })
                  }
                >
                  <Icon name={folded ? "list-tree" : "fold"} />
                </Button>
              )}
              <QuickOpenButton model={model} taskId={taskId} />
            </PaneTools>
          )}
        </div>
      </Fold>
    </div>
  )
}
