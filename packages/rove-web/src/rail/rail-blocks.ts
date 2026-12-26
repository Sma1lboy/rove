import { type TreeGuide, treeGuides as sharedTreeGuides } from "@sma1lboy/rove-core/lib/pure/display/tree-guides.ts"
import type { TaskRow } from "rove-bridge/protocol"
import { isBot } from "../bots/bots.ts"
import type { NavRow, SortMode } from "./rail.ts"

export function dragSteps(tasks: readonly TaskRow[], from: TaskRow, to: TaskRow): number | null {
  const same = (task: TaskRow) => task.repo === from.repo && !task.pinned === !from.pinned
  if (from.id === to.id || !same(to)) return null
  const ids = tasks
    .filter(same)
    .sort((a, b) => (a.order ?? a.rank) - (b.order ?? b.rank))
    .map((task) => task.id)
  return ids.indexOf(to.id) - ids.indexOf(from.id)
}

export type DropSide = "above" | "below"

export function dropSteps(tasks: readonly TaskRow[], from: TaskRow, to: TaskRow, side: DropSide): number | null {
  const steps = dragSteps(tasks, from, to)
  if (steps === null) return null
  if (side === "above" && steps > 0) return steps - 1
  if (side === "below" && steps < 0) return steps + 1
  return steps
}

const SORTED_WORKSPACES: ReadonlySet<SortMode> = new Set(["recent", "activity", "name"])

export const dragsWorkspace = (railSort: SortMode): boolean => !SORTED_WORKSPACES.has(railSort)
export const dragsSession = (sort: SortMode | null): boolean => sort === "default"

export function dropsOn(from: TaskRow, to: TaskRow): boolean {
  if (from.id === to.id) return false
  if (isBot(from) || isBot(to)) return isBot(from) && isBot(to)
  return to.repo === from.repo && !to.pinned === !from.pinned
}

const depthOf = (row: NavRow | undefined): number =>
  row?.kind === "state" && row.parent !== undefined
    ? 0.5
    : row === undefined || row.kind === "project" || row.kind === "state"
      ? 0
      : row.kind === "task" || row.kind === "pane" || row.kind === "round"
        ? row.depth
        : 1

export function blockEnd(rows: readonly NavRow[], i: number): number {
  const depth = depthOf(rows[i])
  let end = i + 1
  while (end < rows.length && depthOf(rows[end]) > depth) end++
  return end
}

export type { TreeGuide }

export function treeGuides(rows: readonly NavRow[], i: number): TreeGuide[] {
  return sharedTreeGuides(rows.length, (index) => depthOf(rows[index]), i)
}

export function allTreeGuides(rows: readonly NavRow[]): ReadonlyArray<readonly TreeGuide[] | undefined> {
  const out: Array<readonly TreeGuide[] | undefined> = new Array(rows.length)
  const open: boolean[] = []
  for (let i = rows.length - 1; i >= 0; i--) {
    const depth = depthOf(rows[i])
    if (depth >= 2) {
      const guides: TreeGuide[] = []
      for (let d = 2; d <= depth; d++) {
        const more = open[d] === true
        guides.push(d === depth ? (more ? "tee" : "elbow") : more ? "pipe" : "blank")
      }
      out[i] = guides
    }
    for (let k = Math.floor(depth) + 1; k < open.length; k++) open[k] = false
    if (depth >= 2 && Number.isInteger(depth)) open[depth] = true
  }
  return out
}

export function previewDrop(rows: readonly NavRow[], fromId: string, toId: string, side: DropSide): readonly NavRow[] {
  const from = rows.findIndex((row) => row.id === fromId)
  if (from < 0 || fromId === toId) return rows
  const end = blockEnd(rows, from)
  const block = rows.slice(from, end)
  const rest = [...rows.slice(0, from), ...rows.slice(end)]
  const to = rest.findIndex((row) => row.id === toId)
  if (to < 0) return rows
  const at = side === "above" ? to : blockEnd(rest, to)
  return [...rest.slice(0, at), ...block, ...rest.slice(at)]
}

export interface RowSlot {
  readonly top: number
  readonly gap: number
  readonly height: number
}

const isHead = (row: NavRow | undefined) => row?.kind === "project" || row?.kind === "state"

export function previewShifts(
  rows: readonly NavRow[],
  shown: readonly NavRow[],
  slots: ReadonlyMap<string, RowSlot>,
): ReadonlyMap<string, number> {
  const at = rows.map((row) => slots.get(row.id))
  if (at.some((slot) => !slot) || shown.some((row) => !slots.has(row.id))) return new Map()
  const gaps = rows.flatMap((row, i) => (i > 0 && isHead(row) ? [at[i]?.gap ?? 0] : []))
  const headGap = gaps.length ? Math.min(...gaps) : 0
  const out = new Map<string, number>()
  let y = Math.min(...at.map((slot) => slot?.top ?? 0))
  for (const [i, row] of shown.entries()) {
    const slot = slots.get(row.id) as RowSlot
    const gapHere = at[i]?.gap ?? 0
    if (i > 0) y += isHead(row) ? (isHead(rows[i]) ? gapHere : headGap) : slot.gap
    if (y !== slot.top) out.set(row.id, y - slot.top)
    y += slot.height
  }
  return out
}
