import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react"
import type { DiffFileRow, TaskRow } from "rove-bridge/protocol"
import { rereadEvery } from "../artifacts/live-reload.ts"
import { deliverToSession } from "../browser/browser-deliver.ts"
import { type FileState, STATE_LETTER, STATE_TONE, treeStates } from "../diff/file-status.ts"
import { DocsSection } from "../docs/docs-section.tsx"
import { FilesUnread, isFolderGone } from "../files/folder-gone.tsx"
import { QuickOpenButton } from "../files/quick-open.tsx"
import { searchAsked } from "../files/search-asked.ts"
import { SearchHead } from "../files/search-head.tsx"
import { SearchResults, useSearchResults } from "../files/search-results.tsx"
import { useShownFile } from "../files/shown-file.ts"
import { askSearch, useTextSearch } from "../files/text-search.ts"
import { t, useLocale } from "../i18n/index.ts"
import { everyVisible } from "../lib/every-visible.ts"
import { keptMap } from "../lib/kept/kept-map.ts"
import { useKeptScroll } from "../lib/kept/scroll-hold.ts"
import { lastReply, recall, remember, replyAge, requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { narrowView } from "../panels/panel-layout.ts"
import { openFile } from "../panels/panel-state.ts"
import { ChecksSection } from "../review/checks-section.tsx"
import { changesItem, openChanges } from "../review/open-changes.ts"
import { PrStrip } from "../review/pr-strip.tsx"
import { BackgroundSection } from "../settings/background-section.tsx"
import { followLinkTo } from "../shell/nav-history.ts"
import { useStore } from "../store.ts"
import { type MenuItem, openMenu, toast } from "../ui.ts"
import { Pending } from "../ui/controls/stale.tsx"
import { copy } from "../ui/copy-text.ts"
import { GLYPH, ROW_TITLE, rowClass } from "../ui/rail/row.ts"
import { PANE, PANE_HINT, PANE_INSET, PANE_LEAD, PANE_REST, PaneHead } from "../ui/shell/pane.tsx"
import { TONE } from "../ui/status/tone.ts"
import { buildFileTree, flattenFileTree, foldersAbove, parentRow } from "./file-tree.ts"
import { PortsStrip } from "./ports-strip.tsx"

const FILES_FRESH_MS = 10_000
const LOOK_MS = 2_000
const MAX_FILES_MEMORY = 50
const lastSeenChange = new Map<string, string>()

const MAX_KEPT_FOLDERS = 300

interface FilesViewMemory {
  readonly expanded: ReadonlySet<string>
  readonly cursor: number
  readonly scrollTop: number
  readonly revealed?: string
}
type Kept = Omit<FilesViewMemory, "expanded"> & { readonly expanded: readonly string[] }

const filesMemory = keptMap("rove.web.filesView", MAX_FILES_MEMORY, (raw): raw is Kept => {
  const kept = raw as Partial<Kept> | null
  return Array.isArray(kept?.expanded) && Number.isFinite(kept.cursor) && Number.isFinite(kept.scrollTop)
})

export function readFilesMemory(taskId: string): FilesViewMemory {
  const hit = filesMemory.get(taskId)
  return { cursor: 0, scrollTop: 0, ...hit, expanded: new Set(hit?.expanded) }
}

export function writeFilesMemory(taskId: string, patch: Partial<FilesViewMemory>): void {
  const next = { ...readFilesMemory(taskId), ...patch }
  filesMemory.set(taskId, { ...next, expanded: [...next.expanded].slice(-MAX_KEPT_FOLDERS) })
}

interface FileList {
  readonly files: readonly string[]
  readonly truncated?: boolean
  readonly root?: string
  readonly replyKey?: string
}

const listEvery = ({ files, root, replyKey }: FileList): number =>
  root && replyKey ? LOOK_MS : Math.max(FILES_FRESH_MS, rereadEvery(files.join().length, 1))

async function rereadStates(model: AppModel, taskId: string): Promise<ReadonlyMap<string, FileState>> {
  const reply = await model.client.request<{ files: DiffFileRow[] }>("diff.files", { taskId, refresh: true })
  return treeStates(remember(model, "diff.files", { taskId }, reply).files)
}

export const clearFilesMemory = filesMemory.clear

function rememberChange(taskId: string, key: string): void {
  lastSeenChange.delete(taskId)
  lastSeenChange.set(taskId, key)
  if (lastSeenChange.size <= 64) return
  const oldest = lastSeenChange.keys().next().value
  if (oldest !== undefined) lastSeenChange.delete(oldest)
}

const bringUp = (box: HTMLElement | null, i: number) =>
  box?.querySelector(`[data-row="${i}"]`)?.scrollIntoView({ block: "nearest" })

interface Row {
  readonly path: string
  readonly label: string
  readonly depth: number
  readonly dir: boolean
  readonly open: boolean
  readonly state: FileState | undefined
}

export function FilesView({ model, task, narrow = false }: { model: AppModel; task: TaskRow; narrow?: boolean }) {
  useLocale()
  const changeKey = JSON.stringify(task.changes ?? null)
  const [files, setFiles] = useState<readonly string[] | null>(
    () => lastReply<{ files: string[] }>(model, "files.list", { taskId: task.id })?.files ?? null,
  )
  const [states, setStates] = useState<ReadonlyMap<string, FileState>>(() =>
    treeStates(lastReply<{ files: DiffFileRow[] }>(model, "diff.files", { taskId: task.id })?.files ?? []),
  )
  const [stale, setStale] = useState(() => {
    const hit = recall<{ files: string[] }>(model, "files.list", { taskId: task.id })
    if (hit.value === undefined) return false
    if (hit.kept || lastSeenChange.get(task.id) !== changeKey) return true
    const age = replyAge(model, "files.list", { taskId: task.id })
    return age === null || age >= FILES_FRESH_MS
  })
  const [root, setRoot] = useState<string | null>(null)
  const [truncated, setTruncated] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [expanded, setExpandedState] = useState<ReadonlySet<string>>(() => readFilesMemory(task.id).expanded)
  const [cursor, setCursorState] = useState(() => readFilesMemory(task.id).cursor)
  const [steeredPast, setSteeredPast] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)
  const pane = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const keyNav = useRef(false)
  const [listed, setListed] = useState(true)
  const prevTaskId = useRef(task.id)
  const conn = useStore(model.client.conn)

  if (prevTaskId.current !== task.id) {
    prevTaskId.current = task.id
    const saved = readFilesMemory(task.id)
    setExpandedState(saved.expanded)
    setCursorState(saved.cursor)
    setFiles(lastReply<{ files: string[] }>(model, "files.list", { taskId: task.id })?.files ?? null)
    setStates(treeStates(lastReply<{ files: DiffFileRow[] }>(model, "diff.files", { taskId: task.id })?.files ?? []))
  }

  const searching = useTextSearch(task.id).query !== ""
  const results = useSearchResults(model, task.id, root)

  const setExpanded = (update: (cur: ReadonlySet<string>) => ReadonlySet<string>) =>
    setExpandedState((cur) => {
      const next = update(cur)
      writeFilesMemory(task.id, { expanded: next })
      return next
    })
  const setCursor = (next: number) => {
    writeFilesMemory(task.id, { cursor: next })
    setCursorState(next)
    setSteeredPast(shownDoc)
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: changeKey and nonce are refetch triggers.
  useEffect(() => {
    let live = true
    let stop = () => {}
    let shown = lastReply<FileList>(model, "files.list", { taskId: task.id })?.files
    const failed = (err: unknown) => {
      if (!live) return
      setStale(false)
      setError(err)
    }
    const read = () =>
      requestRemembered<FileList>(model, "files.list", { taskId: task.id }).then((r) => {
        if (!live) return
        rememberChange(task.id, changeKey)
        if (shown && shown !== r.files && shown.join() !== r.files.join())
          void rereadStates(model, task.id).then(
            (next) => live && setStates(next),
            () => {},
          )
        shown = r.files
        setFiles(r.files)
        setTruncated(r.truncated === true)
        setRoot(r.root ?? null)
        setError(null)
        setStale(false)
        stop()
        stop = everyVisible(listEvery(r), () => {
          if (pane.current?.offsetParent) void read().catch((err) => isFolderGone(err) && failed(err))
        })
      })
    read().catch(failed)
    return () => {
      live = false
      stop()
    }
  }, [model, task.id, changeKey, nonce, conn.state])

  // biome-ignore lint/correctness/useExhaustiveDependencies: changeKey and nonce are refetch triggers.
  useEffect(() => {
    let live = true
    const unchanged = nonce === 0 && lastSeenChange.get(task.id) === changeKey
    requestRemembered<{ files: DiffFileRow[] }>(
      model,
      "diff.files",
      { taskId: task.id },
      unchanged ? { freshMs: FILES_FRESH_MS } : undefined,
    ).then(
      (r) => live && setStates(treeStates(r.files)),
      () => {},
    )
    return () => {
      live = false
    }
  }, [model, task.id, changeKey, nonce, conn.state])

  const loaded = files !== null
  const tree = useMemo(() => buildFileTree(files ?? []), [files])
  const visible = useMemo(() => flattenFileTree(tree, expanded), [tree, expanded])
  const rows: Row[] = useMemo(
    () =>
      visible.map((r) => ({
        path: r.path,
        label: r.name,
        depth: r.depth,
        dir: r.dir,
        open: r.open,
        state: states.get(r.path),
      })),
    [visible, states],
  )
  const at = Math.min(cursor, Math.max(0, rows.length - 1))

  const { file: shownFile, doc: shownDoc } = useShownFile(task.id)
  const steersHere = shownDoc === null || steeredPast === shownDoc
  const row = steersHere ? rows[at] : undefined
  const view = useStore(narrowView)
  const upNext = useRef<string | null>(null)
  const unseen = shownFile !== null && !searching && readFilesMemory(task.id).revealed !== shownFile
  const toReveal = unseen && files?.includes(shownFile) ? shownFile : null
  // biome-ignore lint/correctness/useExhaustiveDependencies: a phone shows the list again only when its view changes
  useEffect(() => {
    if (!toReveal || !pane.current?.offsetParent) return
    writeFilesMemory(task.id, { revealed: toReveal })
    const next = new Set([...expanded, ...foldersAbove(toReveal)])
    if (next.size > expanded.size) setExpanded(() => next)
    setCursor(flattenFileTree(tree, next).findIndex(({ path }) => path === toReveal))
    const there = rows.findIndex(({ path }) => path === toReveal)
    if (there >= 0) bringUp(scroller.current, there)
    else upNext.current = toReveal
  }, [toReveal, task.id, view])

  useEffect(() => {
    const there = upNext.current ? rows.findIndex(({ path }) => path === upNext.current) : -1
    if (there < 0) return
    upNext.current = null
    bringUp(scroller.current, there)
  }, [rows])

  const onScroll = useKeptScroll(
    scroller,
    task.id,
    loaded,
    (id) => (toReveal ? 0 : readFilesMemory(id).scrollTop),
    (id, scrollTop) => writeFilesMemory(id, { scrollTop }),
  )

  useEffect(() => {
    if (!keyNav.current) return
    keyNav.current = false
    bringUp(scroller.current, at)
  }, [at])

  const toggle = (path: string, open?: boolean) =>
    setExpanded((cur) => {
      const next = new Set(cur)
      if (open ?? !next.has(path)) next.add(path)
      else next.delete(path)
      return next
    })
  const collapseAll = () => {
    const top = tree.children.findIndex(({ name }) => name === rows[at]?.path.split("/")[0])
    setExpanded(() => new Set())
    setCursor(Math.max(0, top))
    setSteeredPast(steeredPast)
  }
  const open = (path: string) => {
    followLinkTo(model, task.id)
    openFile(task.id, path, undefined, "code")
  }
  const mention = (path: string) => {
    void deliverToSession(model, task.id, { text: `@${path} `, inline: true }).then(
      (delivered) => {
        if (delivered === "none") toast(t("files.mentionNoEngine"), "error")
      },
      (e) => toast(e instanceof Error ? e.message : String(e), "error"),
    )
  }
  const onMac = (op: string, path: string, done?: string) =>
    task.machine
      ? toast(t("files.remoteNoExternal", { host: task.machine.label }), "error")
      : void model.client
          .request(op, { taskId: task.id, path })
          .then(() => done && toast(done))
          .catch((e) => toast(e instanceof Error ? e.message : String(e), "error"))
  /* act-ok: 3 menu opens after the reply */
  const openExternal = (path: string) => onMac("file.openExternal", path, t("taskops.openedExternal"))
  const openTerminal = (path: string) =>
    void model.client
      /* act-ok: 3 menu opens after the reply */
      .request("file.openTerminal", { taskId: task.id, path })
      .catch((e) => toast(e instanceof Error ? e.message : String(e), "error"))

  const menuFor = (r: Pick<Row, "path" | "label" | "dir">): MenuItem[] => {
    const rel = r.dir ? r.path.slice(0, -1) : r.path
    const attach: MenuItem = { label: t("files.menu.attach"), key: "a", run: () => mention(r.path) }
    if (rel.startsWith("/"))
      return [
        attach,
        { label: t("files.menu.copyAbsolute"), run: () => void copy(rel, rel) },
        { label: t("files.menu.copyName"), run: () => void copy(r.label, rel) },
      ]
    return [
      attach,
      {
        label: t("files.menu.copy"),
        children: [
          { label: t("files.menu.copyRelative"), run: () => void copy(rel, rel) },
          ...(root ? [{ label: t("files.menu.copyAbsolute"), run: () => void copy(`${root}/${rel}`, rel) }] : []),
          { label: t("files.menu.copyName"), run: () => void copy(r.label, rel) },
        ],
      },
      ...(r.dir
        ? [
            {
              label: t("find.inFolder"),
              section: "open",
              run: () => {
                askSearch(model.client, task.id, { dir: root ? `${root}/${rel}` : rel })
                searchAsked.set(task.id)
              },
            },
          ]
        : []),
      ...changesItem(task, r.path),
      ...(r.dir
        ? []
        : [{ label: t("files.menu.openExternal"), key: "o", section: "open", run: () => openExternal(r.path) }]),
      /* act-ok: 3 menu reveals after the reply */
      { label: t("files.menu.reveal"), section: "open", run: () => onMac("file.reveal", rel) },
      { label: t("files.menu.terminal"), section: "terminal", run: () => openTerminal(rel) },
    ]
  }

  const onKey = (e: KeyboardEvent) => {
    if (searching && e.key === "Escape") {
      e.preventDefault()
      askSearch(model.client, task.id, { query: "" })
      searchAsked.set(task.id)
      return
    }
    if (searching || e.target instanceof HTMLInputElement) return results.onKeyDown(e)
    const key = e.key
    if (key === "j" || key === "ArrowDown") {
      keyNav.current = true
      setCursor(Math.min(rows.length - 1, at + 1))
    } else if (key === "k" || key === "ArrowUp") {
      keyNav.current = true
      setCursor(Math.max(0, at - 1))
    } else if ((key === "l" || key === "ArrowRight") && row?.dir) {
      if (!row.open) toggle(row.path, true)
      else if (at + 1 < rows.length) {
        keyNav.current = true
        setCursor(at + 1)
      }
    } else if ((key === "h" || key === "ArrowLeft") && row) {
      if (row.open) toggle(row.path, false)
      else {
        keyNav.current = true
        setCursor(parentRow(rows, at))
      }
    } else if (key === "/") searchAsked.set(task.id)
    else if (key === "r") setNonce((n) => n + 1)
    else if (key === "D" && e.shiftKey) openChanges(task, ".")
    else if (key === "d" && row) openChanges(task, row.path)
    else if (key === "Enter" && row) {
      if (row.dir) toggle(row.path)
      else open(row.path)
    } else if (key === "a" && row) mention(row.path)
    else if (key === "o" && row && !row.dir) openExternal(row.path)
    else return
    e.preventDefault()
  }

  return (
    <div
      className={`${PANE} ${narrow ? "px-1.5 pt-2.5 pb-2" : "pt-1.5 pb-1.5 pl-0.5"}`}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the pane takes focus so its keys stay scoped to it, as in the TUI
      tabIndex={0}
      ref={pane}
      onKeyDown={onKey}
    >
      <SearchHead model={model} taskId={task.id} onLeave={() => pane.current?.focus()} />
      {searching && (
        <SearchResults model={model} taskId={task.id} narrow={narrow} results={results} menuFor={menuFor} />
      )}
      <div className={searching ? "hidden" : "contents"}>
        {!narrow && <PrStrip model={model} task={task} />}
        <ChecksSection model={model} task={task} />
        <PortsStrip model={model} task={task} />
        <BackgroundSection model={model} task={task} />
        <DocsSection model={model} task={task} narrow={narrow} marked={!steersHere} />
        <PaneHead
          title={t("files.all")}
          open={listed}
          onPress={() => setListed(!listed)}
          tools={
            <>
              {listed && rows.some((one) => one.open) && (
                <Button
                  variant="icon"
                  title={t("find.foldAll")}
                  aria-label={t("find.foldAll")}
                  data-fold-tree=""
                  onClick={collapseAll}
                >
                  <Icon name="fold" />
                </Button>
              )}
              <QuickOpenButton model={model} taskId={task.id} />
            </>
          }
        />
        <div
          ref={scroller}
          className={`${PANE_REST} ${listed ? "grow" : "grow-0 opacity-0"}`}
          inert={!listed}
          onScroll={onScroll}
        >
          <FilesUnread model={model} task={task} error={error} onRetry={() => setNonce((n) => n + 1)} />
          {!error && loaded && rows.length === 0 && <p className={PANE_HINT}>{t("files.emptyAll")}</p>}
          {!loaded && !error && <Pending rows={8} row={narrow ? "h-9" : "h-6"} className={PANE_INSET} />}
          {loaded && !isFolderGone(error) && (
            <div key={task.id} className={staleClass(stale)} aria-busy={stale || undefined}>
              {rows.map((r, i) => (
                <button
                  type="button"
                  key={r.path}
                  data-row={i}
                  className={rowClass({ selected: r === row, size: narrow ? "file-narrow" : "file", pane: true })}
                  style={{ paddingLeft: 6 + r.depth * 14 }}
                  data-align-level={r.depth}
                  title={r.path}
                  onContextMenu={(e) => {
                    setCursor(i)
                    openMenu(e, menuFor(r))
                  }}
                  onClick={() => {
                    setCursor(i)
                    pane.current?.focus()
                    if (r.dir) toggle(r.path)
                    else open(r.path)
                  }}
                >
                  <span className={PANE_LEAD} data-align-left={r.depth ? undefined : "panel"}>
                    {r.dir ? <Chevron right={!r.open} /> : null}
                  </span>
                  <span
                    data-align-left={r.depth ? undefined : "pane-text"}
                    className={`${ROW_TITLE} ${r.state ? TONE[STATE_TONE[r.state]] : ""}`}
                  >
                    {r.label}
                  </span>
                  {r.state && (
                    <span
                      data-align-right="pane-end"
                      className={`${GLYPH} ${TONE[STATE_TONE[r.state]]}`}
                      title={t(`files.state.${r.state}`)}
                    >
                      {r.dir ? "•" : STATE_LETTER[r.state]}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
          {!error && truncated && (
            <p className={PANE_HINT}>{t("files.truncated", { count: (files?.length ?? 0).toLocaleString() })}</p>
          )}
        </div>
        {narrow && (
          <div className="-mx-1.5 mt-auto -mb-2 flex-none">
            <PrStrip model={model} task={task} narrow />
          </div>
        )}
      </div>
    </div>
  )
}
