import { useEffect, useRef } from "react"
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
import { ReviewTray } from "../review/review-tray.tsx"
import type { Preview } from "../ui.ts"
import { Pending, staleClass } from "../ui/stale.tsx"
import { PLACEHOLDER_LINE } from "../ui/text.ts"
import { OtherViewLink } from "./file-mode.tsx"
import { usePreviewControls } from "./preview-controls.ts"
import { usePreviewData } from "./preview-data.ts"

const PREVIEW_HOST = "group/preview @container/preview flex min-h-0 min-w-0 flex-1 flex-col outline-none" // ui-ok: focused preview shows row cursor

export function PreviewView({
  model,
  view,
  active,
  restored,
  onClose,
}: { model: AppModel; view: Preview; active: boolean; restored: boolean; onClose: () => void }) {
  useLocale()
  const touch = isTouch()
  const host = useRef<HTMLDivElement>(null)
  const data = usePreviewData(model, view, active)
  const controls = usePreviewControls({ model, view, data, touch, host, onClose })

  const mounted = useRef(false)
  useEffect(() => {
    if (active && (mounted.current || !restored)) host.current?.focus()
    mounted.current = true
  }, [active, restored])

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
      {data.checkPeers && data.changes?.fresh === data.nonce && data.changes.files.length ? (
        <DiffOverlap model={model} view={view} files={data.changes.files} refresh={data.reload} />
      ) : null}
      <div
        className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto py-1.5 font-mono text-meta/normal"
        onMouseUp={controls.selectDragged}
      >
        {!data.loaded && <Pending rows={12} row="h-5" className="px-3" />}
        {data.loaded && (
          <div className={staleClass(data.stale)} aria-busy={data.stale || undefined}>
            {data.loaded.kind === "text" && (
              <p className={`${PLACEHOLDER_LINE} ${data.loaded.error ? "text-error" : ""}`}>{data.loaded.text}</p>
            )}
            {data.shown.slice(0, controls.draw.count).map((i) => {
              const row = data.rows[i] as DiffRow
              const inCursor = i >= controls.lo && i <= controls.hi
              if (row.kind === "file") {
                const stat = data.stats.get(i)
                const path = row.path
                return (
                  <DiffFileRow
                    key={data.rowIds[i]}
                    index={i}
                    name={row.text}
                    path={path}
                    closed={path !== null && data.folded.has(path)}
                    viewed={path !== null && data.viewed.has(path)}
                    cursor={inCursor}
                    added={stat?.added ?? 0}
                    removed={stat?.removed ?? 0}
                    onToggleFold={controls.stable.fileClick}
                    onToggleViewed={controls.stable.viewedClick}
                  />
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
                    controls.picked &&
                    controls.target &&
                    !controls.composer.node &&
                    i === controls.hi && (
                      <DiffRowActions
                        showRange={touch && controls.anchor === null}
                        ranged={controls.anchor !== null}
                        onComment={controls.composer.add}
                        onRange={() => controls.setAnchor(controls.cursor)}
                        onAsk={controls.askInChat}
                      />
                    )
                  }
                  notes={data.endingAt.get(i)}
                  changed={row.newNo !== null && data.changedLines?.has(row.newNo) === true}
                  syntax={controls.syntax.get(i)}
                  partner={controls.pairs.has(i) ? data.rows[controls.pairs.get(i) as number]?.text : undefined}
                  query={controls.search.hitSet.has(i) ? controls.search.query : undefined}
                  composer={i === controls.composer.row ? controls.composer.node : undefined}
                  editId={i === controls.composer.row ? controls.composer.editId : undefined}
                  onClick={controls.stable.rowClick}
                  onEditNote={controls.stable.editNote}
                />
              )
            })}
          </div>
        )}
        <div ref={controls.draw.end} />
        {controls.composer.row === -1 && controls.composer.node}
      </div>
      <ReviewTray
        notes={data.unsent}
        states={data.states}
        sending={controls.sending}
        onShow={controls.showNote}
        onEdit={controls.editNote}
        onDrop={controls.dropNote}
        onSend={controls.send}
      />
    </div>
  )
}
