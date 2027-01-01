import type { TaskRow, TasksPayload } from "rove-bridge/protocol"
import { isNoProject } from "../rail/rail.ts"

export type TasksEdit = (payload: TasksPayload) => TasksPayload

const patch =
  (id: string, change: Partial<TaskRow>): TasksEdit =>
  (payload) => ({ ...payload, tasks: payload.tasks.map((task) => (task.id === id ? { ...task, ...change } : task)) })

export const provisioned = (id: string): TasksEdit => patch(id, { noWorktree: undefined, worktreeRemoved: undefined })

export const rowAdded =
  (row: TaskRow): TasksEdit =>
  (payload) =>
    [...payload.tasks, ...(payload.archived ?? [])].some((task) => task.id === row.id)
      ? payload
      : { ...payload, tasks: [...payload.tasks, row] }

const renameEdit =
  (id: string, title: string): TasksEdit =>
  (payload) => ({
    ...payload,
    tasks: payload.tasks.map((task) =>
      task.id === id ? { ...task, title, label: task.label === task.title ? title : task.label } : task,
    ),
  })

export function subtree(rows: readonly TaskRow[], id: string): ReadonlySet<string> {
  const ids = new Set([id])
  for (let grew = true; grew; ) {
    grew = false
    for (const row of rows) {
      if (row.parentTaskId && ids.has(row.parentTaskId) && !ids.has(row.id)) {
        ids.add(row.id)
        grew = true
      }
    }
  }
  return ids
}

const orderOf = (task: TaskRow): number => task.order ?? task.rank

function holdProjectPlace(rows: readonly TaskRow[], id: string): TaskRow[] {
  const gone = rows.find((task) => task.id === id)
  if (!gone || isNoProject(gone)) return [...rows]
  const at = orderOf(gone)
  const later = rows
    .filter((task) => task.repo === gone.repo && !isNoProject(task) && orderOf(task) > at)
    .sort((a, b) => orderOf(a) - orderOf(b))
  const step = new Map(later.map((task, i) => [task.id, at + (i + 1) / (later.length + 1)]))
  return rows.map((task) => {
    const order = step.get(task.id)
    return order === undefined ? task : { ...task, order }
  })
}

const inOrder = (rows: readonly TaskRow[]): TaskRow[] => [...rows].sort((a, b) => orderOf(a) - orderOf(b))

function stepped(now: readonly TaskRow[], id: string, delta: -1 | 1): TaskRow[] {
  const rows = inOrder(now)
  const task = rows.find((row) => row.id === id)
  if (!task) return rows
  const peers = rows.filter((row) => row.repo === task.repo && !row.pinned === !task.pinned)
  const other = peers[peers.indexOf(task) + delta]
  if (!other) return rows
  return rows.map((row) => (row === task ? other : row === other ? task : row))
}

function besideProject(now: readonly TaskRow[], repo: string, target: string, after: boolean): TaskRow[] {
  const rows = inOrder(now)
  const block = rows.filter((row) => !isNoProject(row) && row.repo === repo)
  const rest = rows.filter((row) => !block.includes(row))
  const there = rest.flatMap((row, i) => (!isNoProject(row) && row.repo === target ? [i] : []))
  const at = after ? there.at(-1) : there[0]
  if (at === undefined) return rows
  const cut = after ? at + 1 : at
  return [...rest.slice(0, cut), ...block, ...rest.slice(cut)]
}

function orderEdit(rows: readonly TaskRow[]): TasksEdit {
  const order = new Map(rows.map((row, i) => [row.id, i]))
  return (payload) => ({
    ...payload,
    tasks: payload.tasks.map((task) => (order.has(task.id) ? { ...task, order: order.get(task.id) } : task)),
  })
}

export const engineEdit = (id: string, engine: { readonly id: string; readonly name: string }): TasksEdit =>
  patch(id, { engine: { id: engine.id, name: engine.name } })

export const archiveEdit =
  (id: string, archived: boolean, promote = false, only?: readonly string[], adopt?: readonly string[]): TasksEdit =>
  (payload) => {
    const from = archived ? holdProjectPlace(payload.tasks, id) : (payload.archived ?? [])
    const ids = only ? new Set(only) : promote ? new Set([id]) : subtree(from, id)
    const parent = from.find((task) => task.id === id)?.parentTaskId
    const moved = from.filter((task) => ids.has(task.id)).map((task) => ({ ...task, archived }))
    const rest = from
      .filter((task) => !ids.has(task.id))
      .map((task) => (promote && task.parentTaskId === id ? { ...task, parentTaskId: parent } : task))
    return archived
      ? { ...payload, tasks: rest, archived: [...(payload.archived ?? []), ...moved] }
      : {
          ...payload,
          tasks: [
            ...payload.tasks.map((task) => (adopt?.includes(task.id) ? { ...task, parentTaskId: id } : task)),
            ...moved,
          ],
          archived: rest,
        }
  }

export const deleteEdit =
  (id: string, cascade: boolean): TasksEdit =>
  (payload) => {
    const all = [...payload.tasks, ...(payload.archived ?? [])]
    const ids = cascade ? subtree(all, id) : new Set([id])
    const parent = all.find((task) => task.id === id)?.parentTaskId
    const keep = (rows: readonly TaskRow[]) =>
      rows
        .filter((task) => !ids.has(task.id))
        .map((task) => (task.parentTaskId === id ? { ...task, parentTaskId: parent } : task))
    return {
      ...payload,
      tasks: keep(holdProjectPlace(payload.tasks, id)),
      ...(payload.archived ? { archived: keep(payload.archived) } : {}),
    }
  }

type Args = Readonly<Record<string, unknown>>

const EDITS: Readonly<Record<string, (id: string, args: Args, now: readonly TaskRow[]) => TasksEdit>> = {
  "task.pin": (id, a) => patch(id, { pinned: a.pinned === true }),
  "task.keep": (id, a) => patch(id, { kept: a.kept === true } as Partial<TaskRow>),
  "task.group": (id, a) => patch(id, { groupId: a.groupId, groupTitle: a.title } as Partial<TaskRow>),
  "task.rename": (id, a) => renameEdit(id, String(a.title)),
  "task.autoFixCi": (id, a) => patch(id, { autoFixCi: a.enabled === true ? { attempts: 0 } : undefined }),
  "task.archive": (id, a) =>
    archiveEdit(
      id,
      a.archived === true,
      a.promote === true,
      a.only as string[] | undefined,
      a.adopt as string[] | undefined,
    ),
  "task.delete": (id, a) => deleteEdit(id, a.cascade === true),
  "task.startScheduledNow": (id) => patch(id, { startsAt: undefined }),
  "task.cancelScheduledStart": (id) => patch(id, { startsAt: undefined }),
  "task.moveOut": (id) => patch(id, { parentTaskId: undefined }),
  "task.move": (id, a, now) => orderEdit(stepped(now, id, a.direction === "up" ? -1 : 1)),
  "project.move": (_, a, now) => orderEdit(besideProject(now, String(a.repo), String(a.target), a.side === "after")),
  "bots.delete": (id) => deleteEdit(id, false),
  "attention.update": (_, a) => (payload) => {
    const rows = payload.attention ?? []
    const same = (row: (typeof rows)[number]) =>
      a.gateId ? row.gateId === a.gateId : row.episodeKey === a.key && row.at === a.at
    if (a.action === "handle") return { ...payload, attention: rows.filter((row) => !same(row)) }
    if (a.action === "hold")
      return {
        ...payload,
        attention: rows.map((row) => {
          if (!same(row) || !row.interrupted) return row
          const { autoAt: _planned, ...interrupted } = row.interrupted
          return { ...row, interrupted }
        }),
      }
    const change =
      a.action === "later"
        ? { later: true }
        : a.action === "restore"
          ? { later: false }
          : a.action === "read"
            ? { unread: false }
            : null
    if (!change) return payload
    return { ...payload, attention: rows.map((row) => (same(row) ? { ...row, ...change } : row)) }
  },
}

export const EDITED_OPS: readonly string[] = Object.keys(EDITS)

export function taskEdit(op: string, args: Args, now: readonly TaskRow[] = []): TasksEdit | null {
  return EDITS[op]?.(String(args.taskId), args, now) ?? null
}

export const worktreeGone = (task: Pick<TaskRow, "worktreeRemoved" | "machine">): boolean =>
  task.worktreeRemoved === true && !task.machine

export function needsWorktree(rows: readonly TaskRow[] | undefined, taskId: string, reopen: boolean): boolean {
  const row = rows?.find((task) => task.id === taskId)
  return row?.noWorktree === true && (reopen || !worktreeGone(row))
}
