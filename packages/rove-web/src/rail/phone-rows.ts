import type { ModPaneView } from "@sma1lboy/rove-core/lib/mods-core.ts"
import type { TaskRow } from "rove-bridge/protocol"
import { createStore } from "../store.ts"
import type { PageId } from "../ui.ts"

export function sessionLine2(task: Pick<TaskRow, "branch" | "changes">): { branch: string; behind: string | null } {
  const behind = task.changes && "behind" in task.changes ? (task.changes.behind ?? 0) : 0
  return { branch: task.branch, behind: behind > 0 ? `↓${behind}` : null }
}

export interface ExtPage {
  readonly id: string
  readonly page: PageId
  readonly title: string
  readonly note?: string
  readonly pane?: string
}

export function extPages(
  installed: ReadonlySet<string>,
  panes: readonly ModPaneView[],
  names: { readonly kanban: string; readonly issues: string },
): ExtPage[] {
  const builtin = (["kanban", "issues"] as const)
    .filter((id) => installed.has(id))
    .map((id): ExtPage => ({ id, page: id, title: names[id] }))
  const mods = panes.map((pane): ExtPage => {
    const key = `${pane.plugin}/${pane.id}`
    return { id: `mod:${key}`, page: "mods", title: pane.title, note: pane.plugin, pane: key }
  })
  return [...builtin, ...mods]
}

const LAST_KEY = "rove.web.extPage"
const savedLast = (): string | null => {
  try {
    return localStorage.getItem(LAST_KEY)
  } catch {
    return null
  }
}
export const lastExtPage = createStore<string | null>(typeof localStorage === "undefined" ? null : savedLast())
export const modPane = createStore<string | null>(null)

export function rememberExtPage(entry: ExtPage): void {
  lastExtPage.set(entry.id)
  modPane.set(entry.pane ?? null)
  try {
    localStorage.setItem(LAST_KEY, entry.id)
  } catch {}
}
