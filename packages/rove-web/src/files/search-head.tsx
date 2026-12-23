import { SEARCH_FILE_MAX_MB } from "@sma1lboy/rove-core/lib/pure/files/text-search-result.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { ToolbarSearch } from "@sma1lboy/rove-ui/toolbar-search.tsx"
import { useEffect, useRef } from "react"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { useStore } from "../store.ts"
import { HINT } from "../ui/controls/text.ts"
import { openFolderPick, openQuickOpen } from "./quick-open.tsx"
import { searchAsked } from "./search-asked.ts"
import { askSearch, countHits, resumeSearch, stopSearch, useTextSearch } from "./text-search.ts"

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

  useEffect(() => resumeSearch(client, taskId), [client, taskId])
  useEffect(() => {
    if (asked !== taskId) return
    searchAsked.set(null)
    input.current?.focus()
    input.current?.select()
  }, [asked, taskId])

  return (
    <div className="flex-none pb-1.5">
      <div className="flex items-center gap-1" data-align-controls>
        <ToolbarSearch
          ref={input}
          className="min-w-0 flex-1"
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
        <Button
          variant="icon"
          className="min-h-8 min-w-8"
          title={t("find.openTitle")}
          aria-label={t("find.openTitle")}
          onClick={() => openQuickOpen(model, taskId)}
        >
          <Icon name="file-search" narrow="md" />
        </Button>
      </div>
      <Fold open={active}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-2 pt-1.5">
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
        <p className={`${HINT} m-0 flex min-h-6 flex-wrap items-center gap-x-2 px-2 pt-1`} aria-live="polite">
          <SearchStatus model={model} taskId={taskId} />
        </p>
      </Fold>
    </div>
  )
}
