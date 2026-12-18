import type { CSSProperties, DragEvent, HTMLAttributes } from "react"
import { useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { isBot } from "../bots/bots.ts"
import { whenDragEnds } from "../lib/drag-end.ts"
import { useDropSettle } from "../lib/drop-settle.ts"
import type { AppModel } from "../model.ts"
import { tc } from "../shell/tui-copy.ts"
import { useStore } from "../store.ts"
import { toast } from "../ui.ts"
import { moveBot, moveTaskBy } from "./move-mode.ts"
import {
  type DropSide,
  type RowSlot,
  blockEnd,
  dragsSession,
  dragsWorkspace,
  dropSteps,
  dropsOn,
  previewDrop,
  previewShifts,
} from "./rail-blocks.ts"
import { railGroup } from "./rail-group.ts"
import { placePin } from "./rail-pins.ts"
import { useRowSlide } from "./rail-slide.ts"
import { BOTS_KEY, type NavRow, type SortMode, isNoProject } from "./rail.ts"

export type DragProps = Pick<HTMLAttributes<HTMLElement>, "draggable" | "onDragStart" | "onDragEnd">

export interface RowPlace {
  readonly "data-row": string
  readonly "data-lifted"?: ""
  readonly style?: CSSProperties
}

interface Drag {
  readonly fromRow: string
  readonly from: TaskRow
  readonly toRow: string
  readonly to: TaskRow
  readonly side: DropSide
  readonly project: boolean
  readonly landed?: true
}

let blank: HTMLImageElement | null = null
export const noGhost = (): HTMLImageElement => {
  if (!blank) {
    blank = new Image()
    blank.src = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
  }
  return blank
}

const nested = (row: NavRow | undefined): boolean =>
  (row?.kind === "task" || row?.kind === "pane" || row?.kind === "round") && row.depth > 1

function measureRowSlots(body: Element | null): Map<string, RowSlot> {
  const els = [...(body?.querySelectorAll<HTMLElement>("[data-row]") ?? [])]
  return new Map(
    els.map((el, i) => {
      const prev = els[i - 1]
      const gap = prev ? el.offsetTop - prev.offsetTop - prev.offsetHeight : 0
      return [el.dataset.row ?? "", { top: el.offsetTop, gap, height: el.offsetHeight }]
    }),
  )
}

function rowBlockHeight(rows: readonly NavRow[], from: number, slots: ReadonlyMap<string, RowSlot>): number {
  return rows
    .slice(from, blockEnd(rows, from))
    .reduce((h, r, i) => h + (slots.get(r.id)?.height ?? 0) + (i > 0 ? (slots.get(r.id)?.gap ?? 0) : 0), 0)
}

function commitRowDrop(
  model: AppModel,
  tasks: readonly TaskRow[],
  now: Drag,
  pinsOnly: boolean,
  latestTasks: readonly TaskRow[],
  settle: (p: Promise<unknown>) => void,
  land: () => void,
): void {
  if (now.toRow === now.fromRow) {
    land()
    return
  }
  if (now.project) {
    const args = { repo: now.from.repo, target: now.to.repo, side: now.side === "above" ? "before" : "after" }
    settle(
      model.client.request("project.move", args).catch((err: unknown) => {
        toast(tc("tasks", "toast.moveFailed", { error: err instanceof Error ? err.message : String(err) }), "error")
        throw err
      }),
    )
    return
  }
  if (pinsOnly) {
    placePin(latestTasks, model.tasks.get()?.tasks ?? latestTasks, now.from.id, now.to.id, now.side)
    land()
    return
  }
  if (isBot(now.from)) {
    settle(moveBot(model, now.from, now.to, now.side === "above" ? "before" : "after"))
    return
  }
  const steps = dropSteps(tasks, now.from, now.to, now.side)
  if (steps) settle(moveTaskBy(model, now.from.id, steps))
  else land()
}

function resolveDragTask(
  row: NavRow,
  state: {
    enabled: boolean
    tasks: readonly TaskRow[]
    sortOf: (task: TaskRow) => SortMode | null
    railSortNow: SortMode
    pinsOnly: boolean
  },
): TaskRow | null {
  if (!state.enabled || row.machine !== undefined) return null
  if (row.kind === "project")
    return row.noProject || row.id === `project:${BOTS_KEY}` || !dragsWorkspace(state.railSortNow)
      ? null
      : (state.tasks.find((task) => task.repo === row.repo && !isNoProject(task)) ?? null)
  if (row.kind !== "task" || row.depth !== 1) return null
  if (state.pinsOnly) return row.task.pinned ? row.task : null
  const pinned = row.task.pinned && state.sortOf(row.task) !== null
  return isBot(row.task) || pinned || dragsSession(state.sortOf(row.task)) ? row.task : null
}

function findDragTarget(
  rows: readonly NavRow[],
  i: number,
  now: Drag,
  pinsOnly: boolean,
  taskOf: (row: NavRow) => TaskRow | null,
): { row: string; task: TaskRow } | null {
  let at = i
  if (now.project) while (at > 0 && rows[at]?.kind !== "project") at--
  else while (at > 0 && nested(rows[at])) at--
  const row = rows[at]
  if (!row || (row.kind === "project") !== now.project) return null
  const task = taskOf(row)
  const fits = pinsOnly ? task?.pinned : task && dropsOn(now.from, task)
  if (!task || (!now.project && !fits)) return null
  return { row: row.id, task }
}

function nextDragOnOver(
  e: DragEvent,
  now: Drag,
  rows: readonly NavRow[],
  dy: number,
  blockHeight: number,
  pinsOnly: boolean,
  taskOf: (row: NavRow) => TaskRow | null,
): Drag | null {
  const id = (e.target as Element).closest<HTMLElement>("[data-row]")?.dataset.row
  const at = rows.findIndex((r) => r.id === id)
  const hit = findDragTarget(rows, at, now, pinsOnly, taskOf)
  const from = rows.findIndex((r) => r.id === now.fromRow)
  const onBlock = at >= from && at < blockEnd(rows, from)
  const off =
    at >= 0 ||
    !now.project ||
    (e.target as Element).closest("[data-group-row]") !== null ||
    e.clientY > (e.currentTarget.lastElementChild?.getBoundingClientRect().bottom ?? Number.POSITIVE_INFINITY)
  if (!hit && off && !onBlock && now.toRow !== now.fromRow)
    return { ...now, toRow: now.fromRow, to: now.from, side: "above" }
  if (!hit || hit.row === now.fromRow) return null
  const top = e.currentTarget.querySelector(`[data-row="${CSS.escape(now.fromRow)}"]`)?.getBoundingClientRect().top
  if (top === undefined || (e.clientY >= top && e.clientY < top + blockHeight)) return null
  const side: DropSide = e.clientY < top ? "above" : "below"
  if (side === "above" ? dy >= 0 : dy <= 0) return null
  return now.toRow !== hit.row || now.side !== side ? { ...now, toRow: hit.row, to: hit.task, side } : null
}

export function useRowDrag(
  model: AppModel,
  tasks: readonly TaskRow[],
  enabled: boolean,
  railSortNow: SortMode,
  sortOf: (task: TaskRow) => SortMode | null,
  rowOrderKey: string,
) {
  const [drag, setDrag] = useState<Drag | null>(null)
  const land = useRef<() => void>(() => setDrag(null))
  const { settling, settle } = useDropSettle(tasks, () => land.current())
  const railBody = useRef<Element | null>(null)
  useRowSlide(rowOrderKey, drag !== null || settling)
  const live = useRef<Drag | null>(null)
  const shown = useRef<readonly NavRow[]>([])
  const slots = useRef(new Map<string, RowSlot>())
  const blockHeight = useRef(0)
  const lastY = useRef(0)
  const grouping = useStore(railGroup)
  const pinsOnly = grouping === "latest"
  const latest = useRef({ tasks, enabled, sortOf, railSortNow, pinsOnly })
  latest.current = { tasks, enabled: enabled && grouping !== "state", sortOf, railSortNow, pinsOnly }
  const dragCache = useRef(new Map<string, DragProps>())
  const set = (next: Drag | null) => {
    live.current = next
    setDrag(next)
  }
  const home = (now: Drag) => set({ ...now, toRow: now.fromRow, to: now.from, side: "above" })
  const taskOf = (row: NavRow): TaskRow | null => resolveDragTask(row, latest.current)
  const props = (row: NavRow): DragProps | undefined => {
    if (!taskOf(row)) return undefined
    const cached = dragCache.current.get(row.id)
    if (cached) return cached
    const rowId = row.id
    const next: DragProps = {
      draggable: true,
      onDragStart: (e: DragEvent) => {
        const rows = shown.current
        const from = rows.findIndex((r) => r.id === rowId)
        const current = from >= 0 ? rows[from] : undefined
        const task = current ? taskOf(current) : null
        if (!current || !task) return
        e.dataTransfer.effectAllowed = "move"
        e.dataTransfer.setDragImage(noGhost(), 0, 0)
        e.dataTransfer.setData("text/plain", task.id)
        railBody.current = e.currentTarget.closest("[data-rail-body]")
        slots.current = measureRowSlots(railBody.current)
        blockHeight.current = rowBlockHeight(rows, from, slots.current)
        lastY.current = e.clientY
        set({
          fromRow: current.id,
          from: task,
          toRow: current.id,
          to: task,
          side: "above",
          project: current.kind === "project",
        })
        whenDragEnds(() => live.current && set(null))
      },
    }
    dragCache.current.set(rowId, next)
    return next
  }
  const body = {
    onDragOver: (e: DragEvent) => {
      const now = live.current
      if (!now) return
      e.preventDefault()
      const dy = e.clientY - lastY.current
      lastY.current = e.clientY
      const next = nextDragOnOver(e, now, shown.current, dy, blockHeight.current, latest.current.pinsOnly, taskOf)
      if (next) set(next)
    },
    onDragLeave: (e: DragEvent) => {
      const now = live.current
      if (now && now.toRow !== now.fromRow && !e.currentTarget.contains(e.relatedTarget as Node | null)) home(now)
    },
    onDrop: (e: DragEvent) => {
      const now = live.current
      if (!now) return
      e.preventDefault()
      live.current = null
      setDrag({ ...now, landed: true })
      land.current = () => setDrag(null)
      commitRowDrop(model, tasks, now, latest.current.pinsOnly, latest.current.tasks, settle, land.current)
    },
  }
  return {
    props,
    body,
    places: (rows: readonly NavRow[]) => {
      const measured = [...slots.current.keys()]
      const matched = drag && rows.length === measured.length && rows.every((row, i) => row.id === measured[i])
      const now = matched ? drag : null
      shown.current = now ? previewDrop(rows, now.fromRow, now.toRow, now.side) : rows
      const by = now ? previewShifts(rows, shown.current, slots.current) : new Map<string, number>()
      const from = now && !now.landed ? rows.findIndex((row) => row.id === now.fromRow) : -1
      const lifted = new Set(from < 0 ? [] : rows.slice(from, blockEnd(rows, from)).map((row) => row.id))
      return {
        dragging: now && !now.landed ? now.fromRow : null,
        place: (row: NavRow): RowPlace => {
          const dy = by.get(row.id)
          return {
            "data-row": row.id,
            ...(lifted.has(row.id) ? { "data-lifted": "" as const } : {}),
            ...(dy ? { style: { transform: `translateY(${dy}px)` } } : {}),
          }
        },
      }
    },
  }
}
