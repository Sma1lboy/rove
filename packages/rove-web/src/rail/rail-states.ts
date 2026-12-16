import type { TaskRow } from "rove-bridge/protocol"
import { isBot } from "../bots/bots.ts"
import { t } from "../i18n/index.ts"
import { repoLabel } from "./rail-labels.ts"
import { roundKey, roundsAmong } from "./rail-rounds.ts"
import type { WorkspaceViews } from "./rail-views.ts"
import {
  type NavRow,
  type ProjectGroup,
  type RailInput,
  childrenFixed,
  indexChildren,
  isNoProject,
  navRows,
  orderTasks,
} from "./rail.ts"

export const RAIL_STATES = ["needs", "working", "ready", "idle"] as const
export type RailState = (typeof RAIL_STATES)[number]

const KEY_PREFIX = "~state:"

export function stateOf(task: TaskRow): RailState {
  switch (task.rowStatus?.kind) {
    case "attention":
    case "needs-input":
    case "unseen":
      return "needs"
    case "busy":
    case "running":
      return "working"
  }
  switch (task.group) {
    case "waiting-on-you":
      return "needs"
    case "working":
      return "working"
    case "landing":
    case "ready-for-review":
      return "ready"
  }
  return task.pr?.lifecycle === "open" || task.status === "done" ? "ready" : "idle"
}

export const rowRepo = (task: TaskRow | undefined): string | undefined =>
  task && !isNoProject(task) && !isBot(task) ? repoLabel(task.repo) : undefined

function stateGroups(tasks: readonly TaskRow[], input: RailInput): ProjectGroup[] {
  const ordered = orderTasks(tasks, input.sort)
  const { children, nested } = indexChildren([{ repo: "", label: "", tasks: ordered }])
  const roots = ordered.filter((task) => !nested.has(task.id))
  const rounds = roundsAmong(roots)
  const subtree = (root: TaskRow): TaskRow[] => {
    const out: TaskRow[] = []
    const seen = new Set<string>()
    const walk = (task: TaskRow): void => {
      if (seen.has(task.id)) return
      seen.add(task.id)
      out.push(task)
      for (const child of children.get(task.id) ?? []) walk(child)
    }
    walk(root)
    return out
  }
  const bucketOf = new Map<string, RailState>()
  for (const root of roots) {
    const key = roundKey(root)
    const unit = (key === null ? undefined : rounds.get(key)) ?? [root]
    const blocks = unit.map(subtree)
    const best = blocks
      .flat()
      .map(stateOf)
      .reduce((a, b) => (RAIL_STATES.indexOf(b) < RAIL_STATES.indexOf(a) ? b : a))
    for (const block of blocks) for (const task of block) bucketOf.set(task.id, best)
  }
  return RAIL_STATES.flatMap((state): ProjectGroup[] => {
    const rows = ordered.filter((task) => bucketOf.get(task.id) === state)
    return rows.length === 0
      ? []
      : [{ repo: "", label: t(`rail.state.${state}`), key: `${KEY_PREFIX}${state}`, tasks: rows }]
  })
}

export function latestAt(task: TaskRow): number {
  return task.activity?.since ?? (Date.parse(task.updatedAt ?? "") || 0)
}

export const pinRank = (pins: readonly string[]) => {
  const at = new Map(pins.map((id, i) => [id, i]))
  return (task: TaskRow): number => at.get(task.id) ?? pins.length + (task.order ?? task.rank)
}

function latestGroup(tasks: readonly TaskRow[], pins: readonly string[]): ProjectGroup {
  const { children, nested } = indexChildren([{ repo: "", label: "", tasks: [...tasks] }])
  const newest = new Map<string, number>()
  const walk = (task: TaskRow): number => {
    const known = newest.get(task.id)
    if (known !== undefined) return known
    newest.set(task.id, latestAt(task))
    const at = Math.max(latestAt(task), ...(children.get(task.id) ?? []).map(walk))
    newest.set(task.id, at)
    return at
  }
  for (const task of tasks) if (!nested.has(task.id)) walk(task)
  const rank = (task: TaskRow) => newest.get(task.id) ?? latestAt(task)
  const pinned = pinRank(pins)
  const ordered = [...tasks].sort(
    (a, b) =>
      (a.pinned ? 0 : 1) - (b.pinned ? 0 : 1) ||
      (a.pinned ? pinned(a) - pinned(b) : rank(b) - rank(a)) ||
      a.id.localeCompare(b.id),
  )
  return { repo: "", label: "", key: `${KEY_PREFIX}latest`, tasks: childrenFixed(ordered) }
}

export function railLatestRows(input: RailInput): { rows: NavRow[]; groups: ProjectGroup[] } {
  const known = new Set(input.machines.map((machine) => machine.alias))
  const tasks = [
    ...input.tasks.filter((task) => !task.routine),
    ...input.remote.filter((task) => !task.routine && task.machine !== undefined && known.has(task.machine.id)),
  ]
  const rows = navRows([latestGroup(tasks, input.pins ?? [])], input.query, input.fold).filter(
    (row) => row.kind !== "project",
  )
  return { rows, groups: [] }
}

export function railStateRows(input: RailInput): { rows: NavRow[]; groups: ProjectGroup[] } {
  const known = new Set(input.machines.map((machine) => machine.alias))
  const tasks = [
    ...input.tasks.filter((task) => !task.routine),
    ...input.remote.filter((task) => !task.routine && task.machine !== undefined && known.has(task.machine.id)),
  ]
  const listed = navRows(stateGroups(tasks, input), input.query, input.fold)
  const rows = listed.map((row): NavRow => {
    if (row.kind !== "project") return row
    const state = row.id.slice(`project:${KEY_PREFIX}`.length) as RailState
    return { id: `state:${state}`, kind: "state", state, label: row.label }
  })
  return { rows, groups: [] }
}

const worst = (states: readonly RailState[]): RailState =>
  states.reduce((a, b) => (RAIL_STATES.indexOf(b) < RAIL_STATES.indexOf(a) ? b : a), "idle")

export function splitWorkspacesByState(
  rows: readonly NavRow[],
  views: WorkspaceViews,
  byId: ReadonlyMap<string, TaskRow>,
): NavRow[] {
  const out: NavRow[] = []
  let at = 0
  while (at < rows.length) {
    const head = rows[at++]
    if (!head) break
    out.push(head)
    if (head.kind !== "project" || views[head.id]?.group !== "state") continue
    const units: { rows: NavRow[]; tasks: TaskRow[] }[] = []
    for (; at < rows.length && rows[at]?.kind !== "project"; at++) {
      const row = rows[at]
      if (!row) continue
      if (((row.kind === "task" || row.kind === "round") && row.depth === 1) || units.length === 0)
        units.push({ rows: [], tasks: [] })
      const unit = units[units.length - 1]
      if (!unit) continue
      unit.rows.push(row)
      if (row.kind === "round") unit.tasks.push(...row.tasks)
      if (row.kind === "task")
        unit.tasks.push(row.task, ...(row.fold?.descendantIds ?? []).flatMap((id) => byId.get(id) ?? []))
    }
    const bucketed = units.map((unit) => ({ unit, state: worst(unit.tasks.map(stateOf)) }))
    for (const state of RAIL_STATES) {
      const these = bucketed.filter((b) => b.state === state)
      if (these.length === 0) continue
      out.push({
        id: `state:${head.id}:${state}`,
        kind: "state",
        state,
        label: t(`rail.state.${state}`),
        parent: head.id,
        ...(head.machine === undefined ? {} : { machine: head.machine }),
      })
      for (const { unit } of these) out.push(...unit.rows)
    }
  }
  return out
}
