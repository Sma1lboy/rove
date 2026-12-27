import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { Fragment, useEffect, useMemo, useRef } from "react"
import { fullPath } from "../browser/file-home.ts"
import { DiffScopeMenu } from "../diff/diff-base-picker.tsx"
import { DiffFileRow, DiffStubRow } from "../diff/diff-file-row.tsx"
import { DiffLine } from "../diff/diff-line.tsx"
import { DiffOverlap } from "../diff/diff-overlap-strip.tsx"
import { DiffRowActions } from "../diff/diff-row-actions.tsx"
import { DiffSearchField } from "../diff/diff-search.tsx"
import { DiffToolbar } from "../diff/diff-toolbar.tsx"
import { type DiffRow, lineNoRoom } from "../diff/diff.ts"
import { useDrawWindow, windowGroups } from "../diff/draw-window.ts"
import { addToMessage } from "../docs/doc-actions.tsx"
import { passageQuote, renderedPassage } from "../editor/passage.ts"
import { t, useLocale } from "../i18n/index.ts"
import { isTouch } from "../keys/key-hints.ts"
import { useRow } from "../lib/every-row.ts"
import { keptMap } from "../lib/kept/kept-map.ts"
import { useKeptScroll } from "../lib/kept/scroll-hold.ts"
import type { AppModel } from "../model.ts"
import { openDiff } from "../panels/panel-state.ts"
import type { Note } from "../review/review-notes.ts"
import { ReviewTray } from "../review/review-tray.tsx"
import { passageHosts } from "../transcript/quote-selection.tsx"
import type { Preview } from "../ui.ts"
import { Pending } from "../ui/controls/stale.tsx"
import { HINT, PLACEHOLDER_LINE } from "../ui/controls/text.ts"
import { OtherViewLink } from "./file-mode.tsx"
import { usePreviewControls } from "./preview-controls.ts"
import { usePreviewData } from "./preview-data.ts"

const PREVIEW_HOST = "group/preview @container/preview flex min-h-0 min-w-0 flex-1 flex-col outline-none" // ui-ok: focused preview shows row cursor

const scrollMemory = keptMap("rove.web.previewScroll", 50, Number.isFinite as (value: unknown) => value is number)

export const readPreviewScroll = (key: string): number => scrollMemory.get(key) ?? 0
export const writePreviewScroll = scrollMemory.set
const fromKey = (key: string): string => `${key}\0from`
const readFrom = (key: string): number => readPreviewScroll(fromKey(key))
export const clearPreviewScroll = scrollMemory.clear

function notEditing(notes: readonly Note[] | undefined, editing: ReadonlySet<string>): readonly Note[] | undefined {
  return notes?.some((note) => editing.has(note.id)) ? notes.filter((note) => !editing.has(note.id)) : notes
}

export function PreviewView({
  model,
  view,
  active,
  reloadAt,
  onClose,
  notesTo,
}: {
  model: AppModel
  view: Preview
  active: boolean
  restored: boolean
  reloadAt?: number | string
  onClose: () => void
  notesTo?: { readonly taskId: string }
}) {
  useLocale()
  const touch = isTouch()
  const host = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const scrollKey = `${view.taskId}\0${view.path}\0${view.scope}\0${view.file ? "file" : "diff"}`
  const data = usePreviewData(model, view, active, reloadAt)
  const controls = usePreviewControls({ model, view, data, touch, host, onClose })
  const draw = useDrawWindow({
    scroller,
    shown: data.shown,
    reach: data.shown.indexOf(controls.cursor),
    viewKey: scrollKey,
    readFrom,
  })
  const onScroll = useKeptScroll(scroller, scrollKey, data.loaded !== null, readPreviewScroll, (key, top) => {
    writePreviewScroll(key, top)
    if (draw.from !== readFrom(key)) writePreviewScroll(fromKey(key), draw.from)
    draw.scrolled(top)
  })

  const quotes = view.file === true && !data.isDiff
  const quoteTo = notesTo?.taskId ?? view.taskId
  const quotePath = fullPath(useRow(model, view.taskId), view.path)
  useEffect(() => {
    const box = scroller.current
    if (!box || !quotes) return
    passageHosts.set(box, {
      pick: (range, text) => {
        const passage = renderedPassage(range, text)
        const quote = passage && passageQuote(quotePath, passage)
        return quote ? () => void addToMessage(model, { id: quoteTo }, quote, false) : null
      },
    })
    return () => void passageHosts.delete(box)
  }, [model, quotes, quoteTo, quotePath])

  const { composer } = controls
  const room = useMemo(() => lineNoRoom(data.rows), [data.rows])
  const listedOnly = useMemo(
    () => (view.path === "." ? data.rows.filter((row) => row.stub && row.stub.kind !== "repo").length : 0),
    [data.rows, view.path],
  )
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
    if (row.stub) {
      const path = row.stub.kind !== "repo" && row.path !== null ? row.path : null
      const open = path ? () => openDiff({ taskId: view.taskId, path, scope: view.scope }) : undefined
      return <DiffStubRow key={data.rowIds[i]} index={i} text={row.text} cursor={inCursor} onOpen={open} />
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
        jump={quotes && view.jump?.line === row.newNo ? view.jump : undefined}
        lines={quotes}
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
        data-quote-to={quotes ? scrollKey : undefined}
        className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto py-1 font-mono text-meta/normal"
        style={room}
        onMouseUp={controls.selectDragged}
        onScroll={onScroll}
      >
        {!data.loaded && <Pending rows={12} row="h-5" className="px-3" />}
        {data.loaded && (
          <div className={staleClass(data.stale)} aria-busy={data.stale || undefined}>
            {data.loaded.kind === "text" &&
              (data.loaded.error ? (
                <ErrorLine className="mx-2 my-3">{data.loaded.text}</ErrorLine>
              ) : (
                <p className={PLACEHOLDER_LINE}>{data.loaded.text}</p>
              ))}
            {listedOnly > 0 && (
              <p className={`${HINT} m-0 px-2 pb-1`}>
                {listedOnly === 1 ? t("preview.listedOnlyOne") : t("preview.listedOnly", { count: listedOnly })}
              </p>
            )}
            {windowGroups(data.rows, data.shown, draw.from, draw.to).map((group) => (
              <div key={data.rowIds[group[0] as number]}>{group.map(drawRow)}</div>
            ))}
          </div>
        )}
        <div ref={draw.end} />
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
