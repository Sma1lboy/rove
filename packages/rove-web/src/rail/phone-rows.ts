import type { ModPaneView } from "@sma1lboy/rove-core/lib/pure/mods-core.ts"
import { chosenBranch } from "@sma1lboy/rove-core/orchestrator/branch-style.ts"
import type { IconName } from "@sma1lboy/rove-ui/icon.tsx"
import type { ReactNode } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { createStore } from "../store.ts"
import type { MenuItem } from "../ui.ts"
import { railHideItem } from "./rail-hidden.ts"

type Named = Pick<TaskRow, "id" | "title" | "label" | "branch" | "changes">

export function sessionLine2(task: Named): { branch: string; behind: string | null } {
  const branch = chosenBranch(task)
  if (!branch) return { branch, behind: null }
  const behind = task.changes && "behind" in task.changes ? (task.changes.behind ?? 0) : 0
  return { branch, behind: behind > 0 ? `↓${behind}` : null }
}

export const modPane = createStore<string | null>(null)

export interface MoreLink {
  readonly id: string
  readonly label: string
  readonly icon: IconName
  readonly mark?: (size: "md" | "lg") => ReactNode
  readonly onOpen: () => void
  readonly menu?: () => readonly MenuItem[]
}

export function morePages(links: readonly MoreLink[], panes: readonly ModPaneView[], openPane: (key: string) => void) {
  const own = panes.map((pane): MoreLink => {
    const key = `${pane.plugin}/${pane.id}`
    return {
      id: `pane:${key}`,
      label: pane.title,
      icon: "puzzle",
      onOpen: () => openPane(key),
      menu: () => [railHideItem(`mod:${pane.plugin}`, pane.name ?? pane.plugin)],
    }
  })
  const kept = links.filter((link) => link.id !== "bots" && !link.id.startsWith("mod:"))
  const mods = kept.findIndex((link) => link.id === "mods")
  return mods < 0 ? [...kept, ...own] : [...kept.slice(0, mods), ...own, ...kept.slice(mods)]
}
