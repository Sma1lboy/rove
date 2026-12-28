import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import type { MouseEvent } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { isBot } from "../bots/bots.ts"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { focusOwner } from "../keys/esc-interrupt.ts"
import { sendAll } from "../lib/send-all.ts"
import type { AppModel } from "../model.ts"
import { archiveMany } from "../sessions/archive/archive-flow.tsx"
import { byMachine, deleteFar } from "../sessions/archive/far-archive.tsx"
import { tc } from "../shell/tui-copy.ts"
import { createStore } from "../store.ts"
import { type MenuItem, dialog, menu, toast } from "../ui.ts"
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

const KEEPS_PICK = '[data-tp-region="rail"], [role="menu"], [role="dialog"], [role="alertdialog"], dialog'

export function bindPickDismiss(): () => void {
  const press = (e: PointerEvent) => {
    if (!(e.target instanceof Element) || !e.target.closest(KEEPS_PICK)) clearPick()
  }
  const frameTookFocus = () => {
    if (document.activeElement?.tagName === "IFRAME") clearPick()
  }
  const onEscape = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.isComposing || dialog.get() !== null || menu.get() !== null) return
    if (focusOwner(document.activeElement as HTMLElement | null) === "terminal") return
    clearPick()
    e.preventDefault()
    e.stopPropagation()
  }
  document.addEventListener("pointerdown", press, true)
  window.addEventListener("keydown", onEscape, true)
  window.addEventListener("blur", frameTookFocus)
  return () => {
    document.removeEventListener("pointerdown", press, true)
    window.removeEventListener("keydown", onEscape, true)
    window.removeEventListener("blur", frameTookFocus)
  }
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
          run: () => {
            const groupId = crypto.randomUUID()
            dialog.set(
              <TextDialog
                title={t("menu.groupName")}
                submitLabel={t("menu.groupSubmit")}
                onSubmit={async (title) => {
                  const results = await sendAll(model, tasks, "task.group", () => ({ groupId, title }))
                  const failed = results.flatMap((r) => (r.status === "rejected" ? [errorText(r.reason)] : []))
                  if (failed.length > 0) throw new Error(failed.join("\n"))
                  clearPick()
                }}
              />,
            )
          },
        },
      ]
    : []
  return [
    ...group,
    ...ungroupItem(model, tasks, t("menu.ungroup")),
    {
      label: t("menu.archiveMany", { count }),
      section: "danger",
      run: () => void archiveMany(model, tasks, clearPick),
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

async function removeMany(model: AppModel, tasks: readonly TaskRow[]): Promise<void> {
  const { here, away } = byMachine(model, tasks)
  for (const [machine, rows] of away) {
    const ids = rows.map((task) => task.id)
    toast(t("menu.removedMany", { count: ids.length }), "info", undefined, undefined, deleteFar(model, machine, ids))
  }
  if (here.length === 0) return clearPick()
  return eachThenForce(
    model,
    here,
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
