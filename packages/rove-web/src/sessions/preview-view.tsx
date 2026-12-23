import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { Fragment, useLayoutEffect, useRef } from "react"
import { DiffScopeMenu } from "../diff/diff-base-picker.tsx"
import { DiffFileRow } from "../diff/diff-file-row.tsx"
import { DiffLine } from "../diff/diff-line.tsx"
import { DiffOverlap } from "../diff/diff-overlap-strip.tsx"
import { DiffRowActions } from "../diff/diff-row-actions.tsx"
import { DiffSearchField } from "../diff/diff-search.tsx"
import { DiffToolbar } from "../diff/diff-toolbar.tsx"
import type { DiffRow } from "../diff/diff.ts"
import { t, useLocale } from "../i18n/index.ts"
import { isTouch } from "../keys/key-hints.ts"
import type { AppModel } from "../model.ts"
import { openDiff } from "../panels/panel-state.ts"
import type { Note } from "../review/review-notes.ts"
import { ReviewTray } from "../review/review-tray.tsx"
import type { Preview } from "../ui.ts"
import { Pending } from "../ui/controls/stale.tsx"
import { PLACEHOLDER_LINE } from "../ui/controls/text.ts"
import { OtherViewLink } from "./file-mode.tsx"
import { usePreviewControls } from "./preview-controls.ts"
import { usePreviewData } from "./preview-data.ts"

const PREVIEW_HOST = "group/preview @container/preview flex min-h-0 min-w-0 flex-1 flex-col outline-none" // ui-ok: focused preview shows row cursor

const MAX_SCROLL_MEMORY = 50
const previewScrollMemory = new Map<string, number>()

export function readPreviewScroll(key: string): number {
  const hit = previewScrollMemory.get(key)
  if (hit === undefined) return 0
  previewScrollMemory.delete(key)
  previewScrollMemory.set(key, hit)
  return hit
}

export function writePreviewScroll(key: string, top: number): void {
  previewScrollMemory.delete(key)
  previewScrollMemory.set(key, top)
  if (previewScrollMemory.size <= MAX_SCROLL_MEMORY) return
  const oldest = previewScrollMemory.keys().next().value
  if (oldest !== undefined) previewScrollMemory.delete(oldest)
}

export function clearPreviewScroll(): void {
  previewScrollMemory.clear()
}

function byFile(rows: readonly DiffRow[], shown: readonly number[]): number[][] {
  const groups: number[][] = []
  for (const i of shown) {
    const last = groups.at(-1)
    if (!last || rows[i]?.kind === "file") groups.push([i])
    else last.push(i)
  }
  return groups
}

function notEditing(notes: readonly Note[] | undefined, editing: ReadonlySet<string>): readonly Note[] | undefined {
  return notes?.some((note) => editing.has(note.id)) ? notes.filter((note) => !editing.has(note.id)) : notes
}

export function PreviewView({
  model,
  view,
  active,
  reloadAt,
  onClose,
}: {
  model: AppModel
  view: Preview
  active: boolean
  restored: boolean
  reloadAt?: number | string
  onClose: () => void
}) {
  useLocale()
  const touch = isTouch()
  const host = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const scrollKey = `${view.taskId}\0${view.path}\0${view.scope}\0${view.file ? "file" : "diff"}`
  const restoredScrollFor = useRef<string | null>(null)
  const data = usePreviewData(model, view, active, reloadAt)
  const controls = usePreviewControls({ model, view, data, touch, host, onClose })

  useLayoutEffect(() => {
    const el = scroller.current
    if (!el || !data.loaded || restoredScrollFor.current === scrollKey) return
    restoredScrollFor.current = scrollKey
    const saved = readPreviewScroll(scrollKey)
    if (saved > 0) el.scrollTop = saved
  }, [data.loaded, scrollKey])

  const { composer } = controls
  const drawRow = (i: number) => {
    const row = data.rows[i] as DiffRow
    const inCursor = i >= controls.lo && i <= controls.hi
    const boxes = composer.boxes(i)
    if (row.kind === "file") {
      const stat = data.stats.get(i)
      const path = row.path
      return (
        <Fragment key={data.rowIds[i]}>
          <div data-file-top={i} className="scroll-mb-10" />
          <DiffFileRow
            index={i}
            name={row.text}
            path={path}
            closed={path !== null && data.folded.has(path)}
            viewed={path !== null && data.viewed.has(path)}
            changedAgain={path !== null && data.changedAgain.has(path)}
            cursor={inCursor}
            added={stat?.added ?? 0}
            removed={stat?.removed ?? 0}
            onToggleFold={controls.stable.fileClick}
            onToggleViewed={controls.stable.viewedClick}
          />
          {boxes}
        </Fragment>
      )
    }
    return (
      <DiffLine
        key={data.rowIds[i]}
        index={i}
        row={row}
        cursor={inCursor}
        noted={data.covered.has(i)}
        actions={
          !view.borrowed &&
          controls.picked &&
          controls.target &&
          !boxes &&
          i === controls.hi && (
            <DiffRowActions
              showRange={touch && controls.anchor === null}
              onComment={composer.add}
              onRange={() => controls.setAnchor(controls.cursor)}
              onAsk={controls.askInChat}
            />
          )
        }
        notes={notEditing(data.endingAt.get(i), composer.editing)}
        changed={row.newNo !== null && data.changedLines?.has(row.newNo) === true}
        syntax={controls.syntax.get(i)}
        partner={controls.pairs.has(i) ? data.rows[controls.pairs.get(i) as number]?.text : undefined}
        query={controls.search.hitSet.has(i) ? controls.search.query : undefined}
        composer={boxes}
        onClick={controls.stable.rowClick}
        onEditNote={controls.stable.editNote}
      />
    )
  }

  return (
    <div
      className={PREVIEW_HOST}
      data-file={data.file && !data.isDiff ? "" : undefined}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the view owns its keys while focused, as the TUI's preview does
      tabIndex={0}
      ref={host}
      onKeyDown={controls.onKey}
    >
      {data.flips && <OtherViewLink taskId={view.taskId} path={view.path} file={data.file} />}
      {(data.isDiff || view.path === "." || view.scope === "turn") && (
        <DiffToolbar
          picker={
            <DiffScopeMenu
              taskId={view.taskId}
              model={model}
              scope={view.scope}
              onScope={(scope) => openDiff({ taskId: view.taskId, path: view.path, scope })}
              base={data.base}
              custom={data.pickedBase}
              onPick={data.pickBase}
              turn={
                data.turnShown === null
                  ? t("review.turnLatest")
                  : t(data.turnShown.live ? "review.turnLive" : "review.turnNumber", { n: data.turnShown.n })
              }
              onTurn={data.setTurnPick}
            />
          }
          search={<DiffSearchField search={controls.search} onDone={() => host.current?.focus()} />}
          ignoreWs={data.ws}
          onToggleWs={data.toggleWs}
          files={data.files.length}
          shape={data.shape}
          added={data.total.added}
          removed={data.total.removed}
          viewed={data.viewed.size}
          allFolded={data.allFolded}
          onFoldAll={() => data.setFold(data.files, !data.allFolded)}
          onNextFile={controls.jumpFile}
          onNextComment={data.placed.some(({ at }) => at) ? controls.jumpComment : null}
        />
      )}
      {data.checkPeers && data.changes?.fresh !== undefined && data.changes.files.length ? (
        <div className={staleClass(data.changes.fresh !== data.nonce)}>
          <DiffOverlap model={model} view={view} files={data.changes.files} refresh={data.reload} />
        </div>
      ) : null}
      <div
        ref={scroller}
        data-diff-scroll
        className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto py-1.5 font-mono text-meta/normal"
        onMouseUp={controls.selectDragged}
        onScroll={(e) => writePreviewScroll(scrollKey, e.currentTarget.scrollTop)}
      >
        {!data.loaded && <Pending rows={12} row="h-5" className="px-3" />}
        {data.loaded && (
          <div className={staleClass(data.stale)} aria-busy={data.stale || undefined}>
            {data.loaded.kind === "text" &&
              (data.loaded.error ? (
                <ErrorLine className="mx-2.5 my-3">{data.loaded.text}</ErrorLine>
              ) : (
                <p className={PLACEHOLDER_LINE}>{data.loaded.text}</p>
              ))}
            {byFile(data.rows, data.shown.slice(0, controls.draw.count)).map((group) => (
              <div key={data.rowIds[group[0] as number]}>{group.map(drawRow)}</div>
            ))}
          </div>
        )}
        <div ref={controls.draw.end} />
        {data.loaded && controls.composer.boxes(null)}
      </div>
      {!view.borrowed && (
        <ReviewTray
          client={model.client}
          taskId={view.taskId}
          nonce={data.nonce}
          notes={data.notes}
          drafts={composer.drafts}
          sending={controls.sending}
          working={data.working}
          onShow={controls.showNote}
          onEdit={controls.editNote}
          onDrop={controls.dropNotes}
          onShowDraft={controls.showDraft}
          onDropDraft={composer.discard}
          onSend={controls.send}
        />
      )}
    </div>
  )
}
