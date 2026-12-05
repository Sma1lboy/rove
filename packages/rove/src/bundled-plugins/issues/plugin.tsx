/** @jsxImportSource @opentui/react */
import type { ComponentProps, ReactNode } from "react"
import type { PageProps } from "../../tui-react/pages/registry"
import type { BundledPlugin } from "../types"
import { bindHost } from "./host"
import type { WorkItemsPage } from "./work-items-page"

let LazyWorkItemsPage: (props: ComponentProps<typeof WorkItemsPage>) => ReactNode = () => null
const loadWorkItemsPage = () => import("./work-items-page").then((m) => m.WorkItemsPage)

function IssuesRailPage(props: PageProps) {
  return (
    <LazyWorkItemsPage
      orchestrator={props.orchestrator}
      focused={props.focused}
      onClose={props.onClose}
      {...(props.selectedTask ? { focusRepo: props.selectedTask.repo } : {})}
      onOpenTask={props.onOpenTask}
    />
  )
}

export const issuesPlugin: BundledPlugin = {
  id: "issues",
  name: "Issues",
  description: "Open GitHub issues for the selected project, via `gh`",
  pages: [
    {
      id: "github",
      title: (h) => h.i18n.t("tasks.nav.issues"),
      order: 30,
      action: "workItems.open",
      factory: (h) => {
        bindHost(h)
        LazyWorkItemsPage = h.ui.lazyPage(loadWorkItemsPage)
        return IssuesRailPage
      },
    },
  ],
}
