import type { DndContextProps } from "@dnd-kit/core"
import type { CSSProperties } from "react"
import { useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { isBot } from "../bots/bots.ts"
import {
  POINTER_DRAG,
  type PointerHit,
  edgeScroll,
  hitOf,
  pointAt,
  releaseOf,
  useMouseDrag,
} from "../lib/drag-pointer.ts"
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

export const dragRow = (target: EventTarget | null | undefined): HTMLElement | null =>
  target instanceof Element ? target.closest<HTMLElement>("[data-row][data-drag]") : null

const pressedRow = (event: Event | null): string | null => dragRow(event?.target)?.dataset.row ?? null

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

const slides = (body: Element): Animation[] =>
  body
    .getAnimations({ subtree: true })
    .filter((a) => a.playState === "running" && (a as CSSTransition).transitionProperty === "transform")

function nextDragOnOver(
  hit: PointerHit & { readonly target: Element },
  body: Element,
  now: Drag,
  rows: readonly NavRow[],
  dy: number,
  blockHeight: number,
  pinsOnly: boolean,
  taskOf: (row: NavRow) => TaskRow | null,
): Drag | null {
  const id = hit.target.closest<HTMLElement>("[data-row]")?.dataset.row
  const at = rows.findIndex((r) => r.id === id)
  const target = findDragTarget(rows, at, now, pinsOnly, taskOf)
  const from = rows.findIndex((r) => r.id === now.fromRow)
  const onBlock = at >= from && at < blockEnd(rows, from)
  const off =
    at >= 0 ||
    !now.project ||
    hit.target.closest("[data-group-row]") !== null ||
    hit.y > (body.lastElementChild?.getBoundingClientRect().bottom ?? Number.POSITIVE_INFINITY)
  if (!target && off && !onBlock && now.toRow !== now.fromRow)
    return { ...now, toRow: now.fromRow, to: now.from, side: "above" }
  if (!target || target.row === now.fromRow) return null
  const top = body.querySelector(`[data-row="${CSS.escape(now.fromRow)}"]`)?.getBoundingClientRect().top
  if (top === undefined || (hit.y >= top && hit.y < top + blockHeight)) return null
  const side: DropSide = hit.y < top ? "above" : "below"
  if (side === "above" ? dy >= 0 : dy <= 0) return null
  return now.toRow !== target.row || now.side !== side ? { ...now, toRow: target.row, to: target.task, side } : null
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
  const land = () => setDrag((d) => (d?.landed ? null : d))
  const { settling, settle } = useDropSettle(tasks, land)
  const railBody = useRef<Element | null>(null)
  useRowSlide(rowOrderKey, drag !== null || settling)
  const live = useRef<Drag | null>(null)
  const shown = useRef<readonly NavRow[]>([])
  const slots = useRef(new Map<string, RowSlot>())
  const blockHeight = useRef(0)
  const lastY = useRef(0)
  const lastHit = useRef<PointerHit | null>(null)
  const grouping = useStore(railGroup)
  const pinsOnly = grouping === "latest"
  const latest = useRef({ tasks, enabled, sortOf, railSortNow, pinsOnly })
  latest.current = { tasks, enabled: enabled && grouping !== "state", sortOf, railSortNow, pinsOnly }
  const sensors = useMouseDrag()
  const set = (next: Drag | null) => {
    live.current = next
    setDrag(next)
  }
  const home = (now: Drag) => set({ ...now, toRow: now.fromRow, to: now.from, side: "above" })
  const taskOf = (row: NavRow): TaskRow | null => resolveDragTask(row, latest.current)
  const start = (rowId: string, y: number) => {
    const rows = shown.current
    const from = rows.findIndex((r) => r.id === rowId)
    const current = from >= 0 ? rows[from] : undefined
    const task = current ? taskOf(current) : null
    if (!current || !task) return
    slots.current = measureRowSlots(railBody.current)
    blockHeight.current = rowBlockHeight(rows, from, slots.current)
    lastY.current = y + (railBody.current?.scrollTop ?? 0)
    lastHit.current = null
    set({
      fromRow: current.id,
      from: task,
      toRow: current.id,
      to: task,
      side: "above",
      project: current.kind === "project",
    })
  }
  const over = (hit: PointerHit | null, lettingGo = false) => {
    const now = live.current
    const body = railBody.current
    if (!now || !body || !hit) return
    lastHit.current = hit
    if (!hit.target || !body.contains(hit.target)) {
      lastY.current = hit.y + body.scrollTop
      if (now.toRow !== now.fromRow) home(now)
      return
    }
    const sliding = hit.target.closest("[data-row]") ? [] : slides(body)
    if (sliding.length > 0 && lettingGo) {
      for (const slide of sliding) slide.finish()
      over(pointAt(hit.x, hit.y))
      return
    }
    if (sliding.length > 0) {
      void Promise.allSettled(sliding.map((a) => a.finished)).then(() => {
        if (lastHit.current === hit) over(pointAt(hit.x, hit.y))
      })
      return
    }
    const dy = hit.y + body.scrollTop - lastY.current
    lastY.current = hit.y + body.scrollTop
    const next = nextDragOnOver(
      { ...hit, target: hit.target },
      body,
      now,
      shown.current,
      dy,
      blockHeight.current,
      latest.current.pinsOnly,
      taskOf,
    )
    if (next) set(next)
  }
  const drop = (hit: PointerHit | null) => {
    const last = lastHit.current
    if (last?.x !== hit?.x || last?.y !== hit?.y || !last?.target?.closest("[data-row]")) over(hit, true)
    const now = live.current
    if (!now) return
    if (!hit?.target || !railBody.current?.contains(hit.target)) {
      set(null)
      return
    }
    live.current = null
    setDrag({ ...now, landed: true })
    commitRowDrop(model, tasks, now, latest.current.pinsOnly, latest.current.tasks, settle, land)
  }
  const context: DndContextProps = {
    sensors,
    ...POINTER_DRAG,
    autoScroll: drag ? edgeScroll(railBody.current) : false,
    onDragStart: (e) => {
      const row = pressedRow(e.activatorEvent)
      if (row) start(row, (e.activatorEvent as MouseEvent).clientY)
    },
    onDragMove: (e) => over(hitOf(e)),
    onDragEnd: (e) => drop(releaseOf(e)),
    onDragCancel: () => live.current && set(null),
  }
  return {
    can: (row: NavRow): boolean => taskOf(row) !== null,
    context,
    bodyRef: (el: Element | null) => {
      railBody.current = el
    },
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
