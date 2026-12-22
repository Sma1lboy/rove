import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import type { KeyboardEvent, MouseEvent } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { isBot } from "../bots/bots.ts"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { taskEdit } from "../lib/optimistic.ts"
import type { AppModel } from "../model.ts"
import { tc } from "../shell/tui-copy.ts"
import { createStore } from "../store.ts"
import { forgetUnsent } from "../transcript/outbox-store.ts"
import { type MenuItem, dialog, toast } from "../ui.ts"
import { ConfirmDialog, TextDialog } from "../ui/controls/dialogs.tsx"
import type { NavRow } from "./rail.ts"

export const railPick = createStore<{ readonly ids: ReadonlySet<string>; readonly anchor: string | null }>({
  ids: new Set(),
  anchor: null,
})

export function clearPick(): void {
  if (railPick.get().ids.size > 0) railPick.set({ ids: new Set(), anchor: railPick.get().anchor })
}

const pickable = (row: NavRow): boolean => row.kind === "task" && !isBot(row.task)

export function pickClick(e: MouseEvent, rowId: string, rows: readonly NavRow[], cursorId: string | null): boolean {
  const { ids, anchor } = railPick.get()
  if (!rows.some((row) => row.id === rowId && pickable(row))) {
    railPick.set({ ids: new Set(), anchor: null })
    return false
  }
  if (e.shiftKey) {
    const taskIds = rows.flatMap((row) => (pickable(row) ? [row.id] : []))
    const from = taskIds.indexOf(anchor ?? cursorId ?? rowId)
    const to = taskIds.indexOf(rowId)
    const [lo, hi] = from < 0 ? [to, to] : [Math.min(from, to), Math.max(from, to)]
    railPick.set({ ids: new Set(taskIds.slice(lo, hi + 1)), anchor: anchor ?? cursorId })
    return true
  }
  if (e.metaKey || e.ctrlKey) {
    const next = new Set(ids)
    if (next.size === 0 && cursorId && rows.some((row) => pickable(row) && row.id === cursorId)) next.add(cursorId)
    if (next.has(rowId)) next.delete(rowId)
    else next.add(rowId)
    railPick.set({ ids: next, anchor: rowId })
    return true
  }
  railPick.set({ ids: new Set(), anchor: rowId })
  return false
}

export function pickEscape(e: KeyboardEvent): boolean {
  if (e.key !== "Escape" || railPick.get().ids.size === 0) return false
  clearPick()
  e.preventDefault()
  return true
}

export function pickRowMenu(model: AppModel, rowId: string, rows: readonly NavRow[]): MenuItem[] | null {
  const { ids } = railPick.get()
  const tasks = rows.flatMap((row) => (row.kind === "task" && ids.has(row.id) ? [row.task] : []))
  if (ids.has(rowId) && tasks.length > 1) return pickMenu(model, tasks)
  clearPick()
  return null
}

export function ungroupItem(model: AppModel, tasks: readonly TaskRow[], label: string): MenuItem[] {
  const grouped = tasks.filter((task) => task.groupTitle !== undefined)
  if (grouped.length === 0) return []
  return [
    {
      label,
      section: "edit",
      run: async () => {
        clearPick()
        const results = await sendAll(model, grouped, "task.group", () => ({}))
        const failed = results.flatMap((r) => (r.status === "rejected" ? [errorText(r.reason)] : []))
        if (failed.length > 0) toast(failed.join("\n"), "error")
      },
    },
  ]
}

function pickMenu(model: AppModel, tasks: readonly TaskRow[]): MenuItem[] {
  const count = tasks.length
  const [first] = tasks
  const localTopLevel = tasks.every((task) => !task.machine && !task.parentTaskId && task.repo === first?.repo)
  const group: MenuItem[] = localTopLevel
    ? [
        {
          label: t("menu.groupMany", { count }),
          section: "edit",
          run: () =>
            dialog.set(
              <TextDialog
                title={t("menu.groupName")}
                submitLabel={t("menu.groupSubmit")}
                onSubmit={async (title) => {
                  clearPick()
                  const groupId = crypto.randomUUID()
                  const results = await sendAll(model, tasks, "task.group", () => ({ groupId, title }))
                  const failed = results.flatMap((r) => (r.status === "rejected" ? [errorText(r.reason)] : []))
                  if (failed.length > 0) toast(failed.join("\n"), "error")
                }}
              />,
            ),
        },
      ]
    : []
  return [
    ...group,
    ...ungroupItem(model, tasks, t("menu.ungroup")),
    {
      label: t("menu.archiveMany", { count }),
      section: "danger",
      run: () => void archiveMany(model, tasks),
    },
    {
      label: t("menu.removeMany", { count }),
      section: "danger",
      danger: true,
      run: () =>
        dialog.set(
          <ConfirmDialog
            title={t("menu.removeManyTitle", { count })}
            body={t("menu.removeManyBody")}
            confirmLabel={tc("tasks", "confirm.deleteConfirm")}
            onConfirm={async () => void removeMany(model, tasks)}
          />,
        ),
    },
  ]
}

function topmost(tasks: readonly TaskRow[]): TaskRow[] {
  const picked = new Set(tasks.map((task) => task.id))
  const parentOf = new Map(tasks.map((task) => [task.id, task.parentTaskId]))
  return tasks.filter((task) => {
    for (let up = task.parentTaskId; up; up = parentOf.get(up)) if (picked.has(up)) return false
    return true
  })
}

function sendAll(
  model: AppModel,
  tasks: readonly TaskRow[],
  op: string,
  args: (task: TaskRow) => Record<string, unknown>,
): Promise<PromiseSettledResult<unknown>[]> {
  const lanes = new Map<string, Promise<unknown>>()
  return Promise.allSettled(
    tasks.map((task) => {
      const params = { taskId: task.id, ...args(task) }
      const lane = task.machine?.id ?? ""
      const send = (lanes.get(lane) ?? Promise.resolve()).then(() => model.client.request(op, params))
      if (op === "task.delete") void send.then(() => forgetUnsent(task.id)).catch(() => {})
      lanes.set(
        lane,
        send.catch(() => {}),
      )
      const edit = taskEdit(op, params)
      return edit ? model.optimistic(edit, () => send) : send
    }),
  )
}

async function eachThenForce(
  model: AppModel,
  tasks: readonly TaskRow[],
  op: string,
  args: (task: TaskRow) => Record<string, unknown>,
  code: string,
  ask: { title: string; body: string; confirm: string },
  done: (count: number) => void,
): Promise<void> {
  clearPick()
  const results = await sendAll(model, tasks, op, args)
  const refused = tasks.filter((_, i) => {
    const r = results[i]
    return r?.status === "rejected" && r.reason instanceof BridgeRequestError && r.reason.code === code
  })
  const failed = tasks.flatMap((task, i) => {
    const r = results[i]
    return r?.status === "rejected" && !refused.includes(task) ? [`${task.label}: ${errorText(r.reason)}`] : []
  })
  const ok = results.filter((r) => r.status === "fulfilled").length
  if (ok > 0) done(ok)
  if (failed.length > 0) toast(failed.join("\n"), "error")
  if (refused.length === 0) return
  dialog.set(
    <ConfirmDialog
      title={ask.title}
      body={`${ask.body}\n\n${refused.map((task) => task.label).join("\n")}`}
      confirmLabel={ask.confirm}
      onConfirm={async () => {
        const again = await sendAll(model, refused, op, (task) => ({ ...args(task), force: true }))
        const won = again.filter((r) => r.status === "fulfilled").length
        if (won > 0) done(won)
        const lost = refused.flatMap((task, i) => {
          const r = again[i]
          return r?.status === "rejected" ? [`${task.label}: ${errorText(r.reason)}`] : []
        })
        if (lost.length > 0) toast(lost.join("\n"), "error")
      }}
    />,
  )
}

export function archiveMany(model: AppModel, tasks: readonly TaskRow[]): Promise<void> {
  return eachThenForce(
    model,
    topmost(tasks),
    "task.archive",
    () => ({ archived: true }),
    "TASK_BUSY",
    {
      title: tc("tasks", "archive.busyTitle"),
      body: t("menu.archiveManyBusy"),
      confirm: tc("tasks", "archive.busyConfirm"),
    },
    (count) => toast(count === 1 ? t("menu.archivedOne") : t("menu.archivedMany", { count })),
  )
}

function removeMany(model: AppModel, tasks: readonly TaskRow[]): Promise<void> {
  return eachThenForce(
    model,
    tasks,
    "task.delete",
    () => ({}),
    "DIRTY_WORKTREE",
    {
      title: t("menu.removeManyDirtyTitle"),
      body: t("menu.removeManyDirtyBody"),
      confirm: tc("tasks", "confirm.forceDeleteConfirm"),
    },
    (count) => toast(t("menu.removedMany", { count })),
  )
}
