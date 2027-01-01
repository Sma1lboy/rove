import { fileMatchRanges } from "@sma1lboy/rove-core/lib/pure/files/file-find.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react"
import type { FilePlace } from "../browser/file-jump.ts"
import { t, useLocale } from "../i18n/index.ts"
import { useHeldEnter } from "../keys/held-enter.ts"
import type { AppModel } from "../model.ts"
import { openFile, showPanel } from "../panels/panel-state.ts"
import { enterWorkspace } from "../shell/layout.ts"
import { followLinkTo } from "../shell/nav-history.ts"
import { composing } from "../terminal/composer/ime.ts"
import { closeDialog, dialog } from "../ui.ts"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { Pending } from "../ui/controls/stale.tsx"
import { FILE_LIST, PALETTE_INPUT, paletteRow } from "../ui/shell/shell.ts"
import { type FoundFile, useFoundFiles } from "./find-files.ts"
import { Marked, shiftRanges } from "./marked.tsx"
import { searchAsked } from "./search-asked.ts"
import { askSearch } from "./text-search.ts"

export function openQuickOpen(model: AppModel, taskId: string): void {
  dialog.set(<FileDialog model={model} taskId={taskId} />)
}

export function QuickOpenButton({ model, taskId }: { model: AppModel; taskId: string }) {
  return (
    <Button
      variant="icon"
      title={t("find.openTitle")}
      aria-label={t("find.openTitle")}
      onClick={() => openQuickOpen(model, taskId)}
    >
      <Icon name="file-search" />
    </Button>
  )
}

export function openFolderPick(model: AppModel, taskId: string, onPick: (dir: string | null) => void): void {
  dialog.set(<FileDialog model={model} taskId={taskId} onPick={onPick} />)
}

type Row =
  | { readonly kind: "session" }
  | { readonly kind: "use"; readonly dir: string }
  | { readonly kind: "file"; readonly file: FoundFile }
  | { readonly kind: "text"; readonly text: string }

function FileName({ file, text, place }: { file: FoundFile; text: string; place?: FilePlace }) {
  const cut = file.path.lastIndexOf("/") + 1
  const ranges = fileMatchRanges(file.path, text)
  return (
    <>
      <span className="max-w-full flex-none truncate">
        <Marked text={file.path.slice(cut)} ranges={shiftRanges(ranges, cut)} />
        {file.folder ? (
          "/"
        ) : place ? (
          <span className="text-subtle-foreground">
            :{place.line}
            {place.column ? `:${place.column}` : ""}
          </span>
        ) : null}
      </span>
      {cut > 0 && (
        <span className="min-w-0 truncate text-meta text-muted-foreground">
          <Marked text={file.path.slice(0, cut - 1)} ranges={ranges} />
        </span>
      )}
    </>
  )
}

function FileDialog(props: { model: AppModel; taskId: string; onPick?: (dir: string | null) => void }) {
  useLocale()
  const { model, taskId, onPick } = props
  const folders = onPick !== undefined
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState(0)
  const found = useFoundFiles(model.client, taskId, query, folders)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const listId = useId()
  const nothing = found.rows.length === 0 && !found.waiting && !found.error
  const rows: readonly Row[] = [
    ...(folders && query === "" ? [{ kind: "session" as const }] : []),
    ...(folders && query !== "" && found.text === "" && found.dir ? [{ kind: "use" as const, dir: found.dir }] : []),
    ...found.rows.map((file) => ({ kind: "file" as const, file })),
    ...(nothing && !folders && found.dir === undefined && query.trim()
      ? [{ kind: "text" as const, text: query.trim() }]
      : []),
  ]
  const index = Math.min(selected, Math.max(0, rows.length - 1))

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new list scrolls back to its selected row
  useEffect(() => {
    list.current?.querySelector(".is-selected")?.scrollIntoView({ block: "nearest" })
  }, [index, found.rows])

  const type = (next: string) => {
    setQuery(next)
    setSelected(0)
  }
  const take = (row: Row | undefined) => {
    if (!row) return
    if (row.kind === "file" && row.file.folder) {
      type(row.file.open)
      input.current?.focus()
      return
    }
    closeDialog()
    if (row.kind === "file" || row.kind === "text") {
      model.select(taskId, model.selection.get().tabId)
      enterWorkspace()
    }
    if (row.kind === "text") {
      showPanel(taskId, "files")
      askSearch(model.client, taskId, { query: row.text, dir: null })
      searchAsked.set(taskId)
    } else if (row.kind === "file") {
      followLinkTo(model, taskId)
      openFile(taskId, row.file.open, found.place, "code")
    } else onPick?.(row.kind === "use" ? row.dir : null)
  }
  const enter = useHeldEnter<string | undefined>(query, found.waiting, (picked, held) => {
    const row =
      held && picked !== undefined
        ? rows.find((one) => one.kind === "file" && one.file.open === picked)
        : rows[held ? 0 : index]
    if ((folders || query.trim() || !held) && !(held && row?.kind === "text")) take(row)
  })
  const onKeyDown = (e: KeyboardEvent) => {
    if (composing(e)) return
    const row = rows[index]
    const n = rows.length
    if (e.key === "ArrowDown") setSelected(n === 0 ? 0 : (index + 1) % n)
    else if (e.key === "ArrowUp") setSelected(n === 0 ? 0 : (index - 1 + n) % n)
    else if (e.key === "Enter") enter(found.early && index > 0 && row?.kind === "file" ? row.file.open : undefined)
    else if (e.key === "Tab" && !e.shiftKey && !found.waiting && row?.kind === "file" && row.file.folder) take(row)
    else return
    e.preventDefault()
  }

  return (
    <DialogShell title={t(folders ? "find.folderTitle" : "find.openTitle")} wide keeps>
      <div className={`${DIALOG_BODY} palette`} onKeyDown={onKeyDown}>
        <input
          ref={input}
          className={PALETTE_INPUT}
          // biome-ignore lint/a11y/noAutofocus: the dialog's only field
          autoFocus
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          value={query}
          placeholder={t(folders ? "find.folderHint" : "find.openHint")}
          aria-label={t(folders ? "find.folderTitle" : "find.openTitle")}
          aria-autocomplete="list"
          aria-controls={listId}
          aria-activedescendant={rows.length > 0 ? `${listId}-${index}` : undefined}
          onChange={(e) => type(e.target.value)}
        />
        <div id={listId} ref={list} className={FILE_LIST} aria-busy={found.waiting}>
          <ErrorLine>{found.error}</ErrorLine>
          {rows.length === 0 && found.waiting && <Pending rows={5} />}
          {nothing && !rows.some(({ kind }) => kind === "session" || kind === "use") && (
            <p className="px-1.5 pb-2 text-muted-foreground">{t(query === "" ? "find.noRecent" : "find.noFiles")}</p>
          )}
          {rows.map((row, i) => (
            <Button
              variant="row"
              key={row.kind === "file" ? row.file.open : row.kind}
              id={`${listId}-${i}`}
              className={paletteRow(i === index)}
              title={row.kind === "file" ? row.file.open : undefined}
              onClick={() => take(row)}
            >
              <span className="flex min-w-0 flex-1 items-baseline gap-2">
                {row.kind === "session" ? (
                  t("find.thisSession")
                ) : row.kind === "use" ? (
                  <span className="truncate">{t("find.useFolder", { dir: row.dir })}</span>
                ) : row.kind === "text" ? (
                  <span className="truncate">{t("find.inText", { text: row.text })}</span>
                ) : (
                  <FileName file={row.file} text={found.text} place={i === index ? found.place : undefined} />
                )}
              </span>
              {row.kind === "file" && row.file.folder ? (
                <Icon name="chevron-right" className="self-center text-subtle-foreground" />
              ) : (
                row.kind === "file" &&
                (row.file.changed || row.file.recent) && (
                  <span className="flex-none self-center text-meta text-subtle-foreground">
                    {t(row.file.changed ? "find.changed" : "find.recent")}
                  </span>
                )
              )}
            </Button>
          ))}
        </div>
      </div>
    </DialogShell>
  )
}
