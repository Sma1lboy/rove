import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { Fragment, type ReactNode, useEffect, useMemo, useRef } from "react"
import { fullPath } from "../browser/file-home.ts"
import { DiffScopeMenu } from "../diff/diff-base-picker.tsx"
import { DiffFileRow, DiffGapRow, DiffStubRow } from "../diff/diff-file-row.tsx"
import { DiffLine } from "../diff/diff-line.tsx"
import { DiffRowActions } from "../diff/diff-row-actions.tsx"
import { DiffBar, DiffHead, DiffSum } from "../diff/diff-toolbar.tsx"
import { type DiffRow, lineNoRoom } from "../diff/diff.ts"
import { useDrawWindow, windowGroups } from "../diff/draw-window.ts"
import { useOthersChanging } from "../diff/use-others-changing.ts"
import { addToMessage } from "../docs/doc-actions.tsx"
import { passageQuote, renderedPassage } from "../editor/passage.ts"
import { t, useLocale } from "../i18n/index.ts"
import { isTouch } from "../keys/key-hints.ts"
import { useRow } from "../lib/every-row.ts"
import { keptMap } from "../lib/kept/kept-map.ts"
import { useKeptScroll } from "../lib/kept/scroll-hold.ts"
import type { AppModel } from "../model.ts"
import { agentOf } from "../new-session/engine-prefill.ts"
import { openDiff, openFile } from "../panels/panel-state.ts"
import { commitsAhead } from "../review/pr-strip.ts"
import type { Note } from "../review/review-notes.ts"
import { ReviewTray } from "../review/review-tray.tsx"
import { passageHosts } from "../transcript/quote-selection.tsx"
import type { MenuItem, Preview } from "../ui.ts"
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

export interface ChangesBar {
  readonly slot: HTMLElement | null
  readonly actions: ReactNode
  readonly news: ReactNode
}

export function PreviewView({
  model,
  view,
  active,
  reloadAt,
  onClose,
  notesTo,
  bar,
  modes,
}: {
  model: AppModel
  view: Preview
  active: boolean
  restored: boolean
  reloadAt?: number | string
  onClose: () => void
  notesTo?: { readonly taskId: string }
  bar?: ChangesBar
  modes?: ReactNode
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
  const task = useRow(model, view.taskId)
  const quotePath = fullPath(task, view.path)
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
  const others = useOthersChanging(model, view, (data.checkPeers && data.changes?.files) || null)
  const setScope = (scope: Preview["scope"]) => openDiff({ taskId: view.taskId, path: view.path, scope })
  const changed = useMemo(
    () =>
      [...data.stats].flatMap(([at, stat]) => {
        const path = data.rows[at]?.path
        return path ? [{ path, at, ...stat }] : []
      }),
    [data.stats, data.rows],
  )
  const more: readonly MenuItem[] = [
    { label: t("review.ignoreWs"), section: "show", checked: data.ws, run: data.toggleWs },
    ...(changed.length > 0
      ? [
          {
            label: t(data.allFolded ? "review.unfoldAll" : "review.foldAll"),
            section: "go",
            run: () => data.setFold(data.files, !data.allFolded),
          },
        ]
      : []),
    ...(data.placed.some(({ at }) => at)
      ? [{ label: t("review.nextNote"), section: "go", run: controls.nextNote }]
      : []),
  ]
  const committed =
    data.loaded?.kind === "text" &&
    data.loaded.error !== true &&
    view.path === "." &&
    view.scope === "working" &&
    task !== undefined &&
    commitsAhead(task) > 0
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
            change={row.change}
            closed={path !== null && data.folded.has(path)}
            viewed={path !== null && data.viewed.has(path)}
            changedAgain={path !== null && data.changedAgain.has(path)}
            cursor={inCursor}
            added={stat?.added ?? 0}
            removed={stat?.removed ?? 0}
            others={path === null ? 0 : others.countOf(path)}
            onToggleFold={controls.stable.fileClick}
            onToggleViewed={controls.stable.viewedClick}
            onOthers={others.open}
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
    if (row.gap) {
      const { path, gap } = row
      const open = path !== null && data.openGap ? () => void data.openGap?.(path, gap) : undefined
      return <DiffGapRow key={data.rowIds[i]} index={i} gap={gap} inside={row.text} cursor={inCursor} onOpen={open} />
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
              above={data.endingAt.has(i)}
              onNote={composer.add}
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
      {modes ? (
        <div className="flex flex-none items-center gap-x-3 px-2 py-1 font-sans">
          {modes}
          {data.flips && <OtherViewLink beside taskId={view.taskId} path={view.path} file={data.file} />}
        </div>
      ) : (
        data.flips &&
        (data.file || !data.isDiff) && <OtherViewLink taskId={view.taskId} path={view.path} file={data.file} />
      )}
      {(data.isDiff || view.path === "." || view.scope === "turn") && (
        <DiffHead
          slot={bar?.slot ?? null}
          picker={
            <DiffScopeMenu
              taskId={view.taskId}
              model={model}
              scope={view.scope}
              onScope={setScope}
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
          also={
            data.flips &&
            !data.file && (
              <Button
                variant="pill"
                className="min-h-7 px-2"
                onClick={() => openFile(view.taskId, view.path, undefined, "code")}
              >
                {t("preview.openFile")}
              </Button>
            )
          }
          search={controls.search}
          more={more}
          onDone={() => host.current?.focus()}
        />
      )}
      {bar && (
        <DiffBar actions={bar.actions} news={bar.news}>
          <DiffSum files={changed} added={data.total.added} removed={data.total.removed} onFile={controls.showFile} />
        </DiffBar>
      )}
      <div
        ref={scroller}
        data-diff-scroll
        data-quote-to={quotes ? scrollKey : undefined}
        className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto pb-4 font-mono text-meta/normal"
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
                <p className={PLACEHOLDER_LINE}>
                  {committed ? t("preview.allCommitted") : data.loaded.text}
                  {committed && (
                    <>
                      {" "}
                      <Button variant="link" onClick={() => setScope("task")}>
                        {t("preview.showAll")}
                      </Button>
                    </>
                  )}
                </p>
              ))}
            {listedOnly > 0 && (
              <p className={`${HINT} m-0 px-2 pb-1`}>
                {listedOnly === 1 ? t("preview.listedOnlyOne") : t("preview.listedOnly", { count: listedOnly })}
              </p>
            )}
            {windowGroups(data.rows, data.shown, draw.from, draw.to).map((group) => (
              <div
                key={data.rowIds[group[0] as number]}
                className={group.length > 1 ? "not-last:pb-2" : "not-last:pb-px"}
              >
                {group.map(drawRow)}
              </div>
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
          agent={agentOf(task)}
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
