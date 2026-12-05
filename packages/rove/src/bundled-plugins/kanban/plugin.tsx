/** @jsxImportSource @opentui/react */
import type { ComponentProps, ReactNode } from "react"
import type { PageProps } from "../../tui-react/pages/registry"
import type { BundledPlugin } from "../types"
import { bindHost, host } from "./host"
import type { KanbanPage } from "./kanban-page"

let LazyKanbanPage: (props: ComponentProps<typeof KanbanPage>) => ReactNode = () => null
const loadKanbanPage = () => import("./kanban-page").then((m) => m.KanbanPage)

function KanbanRailPage(props: PageProps) {
  const startChat = host().issues.useStartChat()
  return (
    <LazyKanbanPage
      orchestrator={props.orchestrator}
      focused={props.focused}
      onClose={props.onClose}
      onStartChat={startChat}
      engineStates={props.engineStates}
      focusTask={props.selectedTask ? { id: props.selectedTask.id, repo: props.selectedTask.repo } : undefined}
      onOpenTask={props.onOpenTask}
    />
  )
}

export const kanbanPlugin: BundledPlugin = {
  id: "kanban",
  name: "Kanban",
  description: "Stories from `rove api issue-*` as a Backlog / In progress / Parked / Done board",
  pages: [
    {
      id: "board",
      title: (h) => h.i18n.t("tasks.nav.kanban"),
      order: 10,
      action: "kanban.open",
      factory: (h) => {
        bindHost(h)
        LazyKanbanPage = h.ui.lazyPage(loadKanbanPage)
        return KanbanRailPage
      },
    },
  ],
}
