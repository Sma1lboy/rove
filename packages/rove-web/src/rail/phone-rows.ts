import type { ModPaneView } from "@sma1lboy/rove-core/lib/mods-core.ts"
import type { TaskRow } from "rove-bridge/protocol"
import { createStore } from "../store.ts"
import type { IconName } from "../ui/icon.tsx"

export function sessionLine2(task: Pick<TaskRow, "branch" | "changes">): { branch: string; behind: string | null } {
  const behind = task.changes && "behind" in task.changes ? (task.changes.behind ?? 0) : 0
  return { branch: task.branch, behind: behind > 0 ? `↓${behind}` : null }
}

export const modPane = createStore<string | null>(null)

export interface MoreLink {
  readonly id: string
  readonly label: string
  readonly icon: IconName
  readonly onOpen: () => void
}

/** The phone's More list: every page link except Bots (its own tab), each open mod pane by name, then Mods. */
export function morePages(links: readonly MoreLink[], panes: readonly ModPaneView[], openPane: (key: string) => void) {
  const own = panes.map((pane): MoreLink => {
    const key = `${pane.plugin}/${pane.id}`
    return { id: `pane:${key}`, label: pane.title, icon: "puzzle", onOpen: () => openPane(key) }
  })
  const kept = links.filter((link) => link.id !== "bots" && !link.id.startsWith("mod:"))
  const mods = kept.findIndex((link) => link.id === "mods")
  return mods < 0 ? [...kept, ...own] : [...kept.slice(0, mods), ...own, ...kept.slice(mods)]
}
