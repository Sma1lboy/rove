import { ResizeGrip } from "@sma1lboy/rove-ui/resize-grip.tsx"
import { type RefObject, useEffect, useRef } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t, useLocale } from "../i18n/index.ts"
import { openMachines } from "../machines/machines-dialog.tsx"
import { RemoteNotice } from "../machines/machines-view.tsx"
import type { AppModel } from "../model.ts"
import { RAIL_DEFAULT_PX, clampRailWidth, railFolded, railWidth } from "../rail/rail-layout.ts"
import { showsView } from "../review/code-home.ts"
import { useMode } from "../sessions/task-colors.ts"
import { useStore } from "../store.ts"
import { engineColorForPack } from "../theme-package/apply.ts"
import { ThemeSlot } from "../theme-package/declarative.tsx"
import { useActiveThemePackage } from "../theme-package/runtime.ts"
import { ownWorktree } from "../theme-package/slot-extras.ts"
import { chatSidebar, sideColumns } from "../transcript/chat-mode.ts"
import { dragLayout, slideLayout } from "../ui.ts"
import { tpPaneCardClass } from "../ui/pages/theme-package.ts"
import { SIDE_BODY, SIDE_COLUMN, sidePanelClass } from "../ui/shell/panel.ts"
import { ColumnDivider, ColumnHead, ColumnView } from "./panel-column.tsx"
import { PANEL_MIN_PX, clampPanelWidth, narrowView, panelDrag, panelExpanded } from "./panel-layout.ts"
import {
  type Column,
  type DiffScope,
  PANEL_KINDS,
  type PanelKind,
  autoScope,
  columnOf,
  columnTracks,
  columnWeights,
  setPanelWidth,
  showKind,
} from "./panel-model.ts"
import { editPanel, parkedBrowserOf, usePanelShown, useParkedBrowser, useTaskPanel } from "./panel-state.ts"

export const KEEP_ALIVE_SESSIONS = 4

export function nextKeepAliveTasks(
  prev: readonly TaskRow[],
  current: TaskRow | null,
  hasBrowser: (taskId: string) => boolean,
  liveTasks?: readonly TaskRow[],
  cap = KEEP_ALIVE_SESSIONS,
): TaskRow[] {
  const byId = liveTasks ? new Map(liveTasks.map((row) => [row.id, row])) : null
  const kept: TaskRow[] = []
  const seen = new Set<string>()
  const push = (row: TaskRow | undefined) => {
    if (!row || seen.has(row.id) || !hasBrowser(row.id)) return
    seen.add(row.id)
    kept.push(byId?.get(row.id) ?? row)
  }
  if (current) push(current)
  for (const row of prev) {
    if (kept.length >= cap) break
    if (byId && !byId.has(row.id)) continue
    push(row)
  }
  return kept.slice(0, cap)
}

function savePanelWidth(taskId: string, px: number | null): void {
  slideLayout()
  editPanel(taskId, (panel) => setPanelWidth(panel, px))
}

function endDrag(panel: HTMLElement | null): void {
  panelDrag.set(null)
  panel?.classList.remove("is-resizing")
  dragLayout(false)
}

function PanelGrip({ taskId, panel }: { taskId: string; panel: RefObject<HTMLElement | null> }) {
  useLocale()
  const from = useRef(0)
  const saved = useTaskPanel(taskId).width
  const dragged = useStore(panelDrag)
  const railPx = () => (railFolded.get() ? 0 : clampRailWidth(railWidth.get() ?? RAIL_DEFAULT_PX))
  const measured = () => Math.round(panel.current?.getBoundingClientRect().width ?? 0)
  const save = (px: number, shown: number) => {
    if (px !== shown) savePanelWidth(taskId, px)
  }
  useEffect(
    () => () => {
      if (panelDrag.get()?.taskId === taskId) endDrag(panel.current)
    },
    [taskId, panel],
  )
  return (
    <ResizeGrip
      edge="left"
      title={t("panel.resize")}
      aria-valuenow={dragged?.px ?? saved}
      aria-valuemin={PANEL_MIN_PX}
      onResizeStart={() => {
        from.current = measured()
        panelDrag.set({ taskId, px: from.current })
        panel.current?.classList.add("is-resizing")
        dragLayout(true)
      }}
      onResize={(dx) => panelDrag.set({ taskId, px: clampPanelWidth(from.current - dx, railPx()) })}
      onResizeEnd={(how) => {
        if (how === "press") return
        const px = panelDrag.get()?.px
        if (how === "drop" && px !== undefined) save(px, from.current)
        endDrag(panel.current)
      }}
      onNudge={(dx) => save(clampPanelWidth(measured() - dx, railPx()), measured())}
      onDoubleClick={() => savePanelWidth(taskId, null)}
    />
  )
}

const viewKey = (col: Column): string => (col.kind === "diff" ? `diff:${col.path}:${col.scope}` : col.kind)

function useSettledDiff(task: TaskRow, columns: readonly Column[]): readonly Column[] {
  const settled = useRef<{ readonly key: string; readonly scope: DiffScope } | null>(null)
  return columns.map((col) => {
    if (col.kind !== "diff" || !col.auto) return col
    const key = `${task.id}:${col.path}`
    const was = settled.current?.key === key ? settled.current.scope : col.scope
    settled.current = { key, scope: autoScope(task.changes, was) }
    return { ...col, scope: settled.current.scope }
  })
}

function TaskPanel({
  model,
  task,
  narrow,
  active,
}: {
  model: AppModel
  task: TaskRow
  narrow: boolean
  active: boolean
}) {
  useLocale()
  const panel = useTaskPanel(task.id)
  const parkedBrowser = useParkedBrowser(task.id)
  const narrowKind = useStore(narrowView)
  const expanded = useStore(panelExpanded)
  const aside = useRef<HTMLElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const kind: PanelKind = narrowKind === "terminal" ? "files" : narrowKind
  const chosen = narrow ? columnOf(panel, kind) : undefined
  useEffect(() => {
    if (active && narrow && !chosen) editPanel(task.id, (p) => showKind(p, kind))
  }, [active, narrow, chosen, kind, task.id])

  useStore(chatSidebar)
  const visible = useSettledDiff(
    task,
    active ? (narrow ? (chosen ? [chosen] : []) : sideColumns(panel.columns, false)) : [],
  )
  const liveBrowser = columnOf(panel, "browser")
  const keptBrowser =
    liveBrowser?.kind === "browser"
      ? liveBrowser
      : parkedBrowser && !visible.some((c) => c.kind === "browser")
        ? parkedBrowser
        : null
  const rendered: readonly { readonly col: Column; readonly hidden: boolean }[] = active
    ? [
        ...visible.map((col) => ({ col, hidden: false })),
        ...(keptBrowser && !visible.some((c) => c.kind === "browser")
          ? [{ col: keptBrowser as Column, hidden: true }]
          : []),
      ]
    : keptBrowser
      ? [{ col: keptBrowser as Column, hidden: true }]
      : []

  const kinds = visible.map((col) => col.kind)
  const shares = narrow ? [1] : columnWeights({ ...panel, columns: visible })
  const tracks = columnTracks(visible, shares, narrow)
  const restored = useRef(visible.map(viewKey))

  const pack = useActiveThemePackage()
  const card = !narrow ? tpPaneCardClass(pack?.manifest.layout?.frame) : ""
  const mode = useMode()
  const framed = !narrow && pack?.manifest.slots?.["panel.frame"]?.component !== undefined
  const changes = task.changes && !("unreadable" in task.changes) ? task.changes : undefined

  const columns = (
    <div className={SIDE_BODY} ref={body} style={active ? { gridTemplateColumns: tracks } : undefined}>
      {rendered.map(({ col, hidden }, index) => (
        <section
          key={col.kind}
          className={hidden ? "hidden" : SIDE_COLUMN}
          data-kind={col.kind}
          data-align-scope=""
          aria-hidden={hidden || undefined}
          style={hidden ? undefined : { gridColumn: 2 * kinds.indexOf(col.kind) + 1 }}
        >
          {!hidden && <ColumnHead taskId={task.id} column={col} narrow={narrow} />}
          <ColumnView
            model={model}
            task={task}
            column={col}
            narrow={narrow}
            restored={restored.current.includes(viewKey(col))}
            index={index}
            hidden={hidden || !active}
            filesOpen={kinds.includes("files")}
          />
        </section>
      ))}
      {active &&
        !narrow &&
        visible
          .slice(1)
          .map((col, i) => (
            <ColumnDivider
              key={`divider:${col.kind}`}
              taskId={task.id}
              kinds={kinds}
              index={i}
              body={body}
              slot={2 * i + 2}
            />
          ))}
    </div>
  )
  return (
    <aside
      data-tp-region={active ? "panel" : undefined}
      data-panel-keepalive={!active ? task.id : undefined}
      aria-hidden={!active || undefined}
      className={active ? `${sidePanelClass(narrow)} ${card}` : "hidden"}
      ref={aside}
      style={active && framed ? { padding: 0 } : undefined}
    >
      {active && !narrow && !expanded && <PanelGrip taskId={task.id} panel={aside} />}
      {narrow ? (
        columns
      ) : (
        <ThemeSlot
          slot="panel.frame"
          data={{
            taskId: task.id,
            title: task.label,
            branch: task.branch || undefined,
            repo: task.repo ? task.repo.split("/").pop() : undefined,
            worktree: ownWorktree(task),
            engineId: task.engine?.id ?? undefined,
            engineName: task.engine?.name,
            model: task.model,
            engineFamily: task.engine?.protocol,
            engineColor: engineColorForPack(pack?.manifest, task.engine, mode),
            statusKind: task.rowStatus?.kind ?? "idle",
            diffStats: changes ? { files: 0, added: changes.added, removed: changes.deleted } : undefined,
            pr: task.pr?.number
              ? { number: task.pr.number, state: task.pr.lifecycle, url: task.pr.url, checkState: task.pr.checkState }
              : undefined,
            views: PANEL_KINDS.filter((k) => showsView(task, k)).map((k) => ({
              kind: k,
              title: t(`panel.${k}`),
              open: kinds.includes(k),
            })),
            activeView: kinds.length === 1 ? kinds[0] : undefined,
            onShowView: (k) =>
              editPanel(task.id, (p) =>
                showKind({ ...p, columns: p.columns.filter((col) => col.kind === k) }, k as PanelKind),
              ),
          }}
          fallback={columns}
        />
      )}
    </aside>
  )
}

export function SidePanel({
  model,
  task,
  remote,
  narrow = false,
}: {
  model: AppModel
  task: TaskRow | null
  remote?: TaskRow["machine"]
  narrow?: boolean
}) {
  const shown = usePanelShown(task?.id ?? null)
  const taskPanel = useTaskPanel(task?.id ?? "")
  const taskParked = useParkedBrowser(task?.id ?? "")
  const liveTasks = useStore(model.tasks)?.tasks
  const framed = useActiveThemePackage()?.manifest.slots?.["panel.frame"]?.component !== undefined
  const open = shown || (framed && !!task)
  const keptRef = useRef<TaskRow[]>([])
  const hasBrowser = (id: string) =>
    id === task?.id
      ? Boolean(columnOf(taskPanel, "browser") || taskParked)
      : Boolean(parkedBrowserOf(id) || keptRef.current.some((r) => r.id === id))
  if (!narrow) {
    keptRef.current = nextKeepAliveTasks(keptRef.current, task, hasBrowser, liveTasks)
  }
  const kept = narrow ? [] : keptRef.current
  const list: TaskRow[] = [...kept]
  if (task && (narrow || open) && !list.some((row) => row.id === task.id)) {
    list.unshift(task)
  }
  const inStableFrameOrder = list.sort((a, b) => (a.id < b.id ? -1 : 1))
  if (!narrow && !open && list.length === 0) return null
  if (list.length > 0) {
    return (
      <>
        {inStableFrameOrder.map((row) => (
          <TaskPanel
            key={row.id}
            model={model}
            task={row}
            narrow={narrow}
            active={row.id === task?.id && (narrow || open)}
          />
        ))}
        {!task && open && remote && (
          <aside data-tp-region="panel" className={sidePanelClass(false)}>
            <RemoteNotice model={model} host={remote.label} alias={remote.id} onMachines={() => openMachines(model)} />
          </aside>
        )}
      </>
    )
  }
  if (!remote || (!narrow && !open)) return null
  return (
    <aside data-tp-region="panel" className={sidePanelClass(false)}>
      <RemoteNotice model={model} host={remote.label} alias={remote.id} onMachines={() => openMachines(model)} />
    </aside>
  )
}
