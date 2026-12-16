import type { CSSProperties, DragEvent, HTMLAttributes } from "react"
import { useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { isBot } from "./bots.ts"
import { useDropSettle } from "./drop-settle.ts"
import type { AppModel } from "./model.ts"
import { moveBot, moveTaskBy } from "./move-mode.ts"
import {
  type DropSide,
  blockEnd,
  dragsSession,
  dragsWorkspace,
  dropSteps,
  dropsOn,
  previewDrop,
} from "./rail-blocks.ts"
import { railGroup } from "./rail-group.ts"
import { placePin } from "./rail-pins.ts"
import { useRowSlide } from "./rail-slide.ts"
import { BOTS_KEY, type NavRow, type SortMode, isNoProject } from "./rail.ts"
import { useStore } from "./store.ts"
import { tc } from "./tui-copy.ts"
import { toast } from "./ui.ts"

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

export function useRowDrag(
  model: AppModel,
  tasks: readonly TaskRow[],
  enabled: boolean,
  railSortNow: SortMode,
  sortOf: (task: TaskRow) => SortMode | null,
) {
  const [drag, setDrag] = useState<Drag | null>(null)
  const land = useRef<() => void>(() => setDrag(null))
  const { settling, settle } = useDropSettle(tasks, () => land.current())
  const railBody = useRef<Element | null>(null)
  useRowSlide(tasks, drag !== null || settling)
  const live = useRef<Drag | null>(null)
  const shown = useRef<readonly NavRow[]>([])
  const slots = useRef(new Map<string, { top: number; gap: number; height: number }>())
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
  const taskOf = (row: NavRow): TaskRow | null => {
    const {
      enabled: isEnabled,
      tasks: allTasks,
      sortOf: getSort,
      railSortNow: railSort,
      pinsOnly: pins,
    } = latest.current
    if (!isEnabled || row.machine !== undefined) return null
    if (row.kind === "project")
      return row.noProject || row.id === `project:${BOTS_KEY}` || !dragsWorkspace(railSort)
        ? null
        : (allTasks.find((task) => task.repo === row.repo && !isNoProject(task)) ?? null)
    if (row.kind !== "task" || row.depth !== 1) return null
    if (pins) return row.task.pinned ? row.task : null
    const pinned = row.task.pinned && getSort(row.task) !== null
    return isBot(row.task) || pinned || dragsSession(getSort(row.task)) ? row.task : null
  }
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
        measure(railBody.current)
        blockHeight.current = rows
          .slice(from, blockEnd(rows, from))
          .reduce(
            (h, r, i) => h + (slots.current.get(r.id)?.height ?? 0) + (i > 0 ? (slots.current.get(r.id)?.gap ?? 0) : 0),
            0,
          )
        lastY.current = e.clientY
        set({
          fromRow: current.id,
          from: task,
          toRow: current.id,
          to: task,
          side: "above",
          project: current.kind === "project",
        })
      },
      onDragEnd: () => live.current && set(null),
    }
    dragCache.current.set(rowId, next)
    return next
  }
  const targetAt = (rows: readonly NavRow[], i: number, now: Drag): { row: string; task: TaskRow } | null => {
    let at = i
    if (now.project) while (at > 0 && rows[at]?.kind !== "project") at--
    else while (at > 0 && nested(rows[at])) at--
    const row = rows[at]
    if (!row || (row.kind === "project") !== now.project) return null
    const task = taskOf(row)
    const fits = latest.current.pinsOnly ? task?.pinned : task && dropsOn(now.from, task)
    if (!task || (!now.project && !fits)) return null
    return { row: row.id, task }
  }
  const body = {
    onDragOver: (e: DragEvent) => {
      const now = live.current
      if (!now) return
      e.preventDefault()
      const dy = e.clientY - lastY.current
      lastY.current = e.clientY
      const id = (e.target as Element).closest<HTMLElement>("[data-row]")?.dataset.row
      const rows = shown.current
      const at = rows.findIndex((r) => r.id === id)
      const hit = targetAt(rows, at, now)
      const from = rows.findIndex((r) => r.id === now.fromRow)
      const onBlock = at >= from && at < blockEnd(rows, from)
      if (!hit && at >= 0 && !onBlock && now.toRow !== now.fromRow)
        return set({ ...now, toRow: now.fromRow, to: now.from, side: "above" })
      if (!hit || hit.row === now.fromRow) return
      const top = e.currentTarget.querySelector(`[data-row="${CSS.escape(now.fromRow)}"]`)?.getBoundingClientRect().top
      if (top === undefined || (e.clientY >= top && e.clientY < top + blockHeight.current)) return
      const side: DropSide = e.clientY < top ? "above" : "below"
      if (side === "above" ? dy >= 0 : dy <= 0) return
      if (now.toRow !== hit.row || now.side !== side) set({ ...now, toRow: hit.row, to: hit.task, side })
    },
    onDrop: (e: DragEvent) => {
      const now = live.current
      if (!now) return
      e.preventDefault()
      live.current = null
      land.current = () => setDrag(null)
      if (now.toRow === now.fromRow) return land.current()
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
      if (latest.current.pinsOnly) {
        placePin(
          latest.current.tasks,
          model.tasks.get()?.tasks ?? latest.current.tasks,
          now.from.id,
          now.to.id,
          now.side,
        )
        return land.current()
      }
      if (isBot(now.from)) return settle(moveBot(model, now.from, now.to, now.side === "above" ? "before" : "after"))
      const steps = dropSteps(tasks, now.from, now.to, now.side)
      if (steps) settle(moveTaskBy(model, now.from.id, steps))
      else land.current()
    },
  }
  const measure = (body: Element | null) => {
    const els = [...(body?.querySelectorAll<HTMLElement>("[data-row]") ?? [])]
    slots.current = new Map(
      els.map((el, i) => {
        const prev = els[i - 1]
        const gap = prev ? el.offsetTop - prev.offsetTop - prev.offsetHeight : 0
        return [el.dataset.row ?? "", { top: el.offsetTop, gap, height: el.offsetHeight }]
      }),
    )
  }
  const shifts = (rows: readonly NavRow[], drag: Drag | null): ReadonlyMap<string, number> => {
    shown.current = drag ? previewDrop(rows, drag.fromRow, drag.toRow, drag.side) : rows
    const out = new Map<string, number>()
    if (!drag) return out
    let y = Math.min(...[...slots.current.values()].map((s) => s.top))
    const isHead = (row: NavRow) => row.kind === "project" || row.kind === "state"
    const groupGap = Math.max(0, ...rows.filter(isHead).map((row) => slots.current.get(row.id)?.gap ?? 0))
    for (const [i, row] of shown.current.entries()) {
      const at = slots.current.get(row.id)
      if (!at) return new Map()
      if (i > 0) y += isHead(row) ? groupGap : at.gap
      if (y !== at.top) out.set(row.id, y - at.top)
      y += at.height
    }
    return out
  }
  return {
    props,
    body,
    places: (rows: readonly NavRow[]) => {
      const measured = [...slots.current.keys()]
      const shown = drag && rows.length === measured.length && rows.every((row, i) => row.id === measured[i])
      const now = shown ? drag : null
      const by = shifts(rows, now)
      const from = now ? rows.findIndex((row) => row.id === now.fromRow) : -1
      const lifted = new Set(from < 0 ? [] : rows.slice(from, blockEnd(rows, from)).map((row) => row.id))
      return {
        dragging: now?.fromRow ?? null,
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
