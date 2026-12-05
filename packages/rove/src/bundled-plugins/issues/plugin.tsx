/** @jsxImportSource @opentui/react */
import { Suspense, lazy } from "react"
import type { PageProps } from "../../tui-react/pages/registry"
import type { BundledPlugin } from "../types"
import { bindHost } from "./host"

const LazyWorkItemsPage = lazy(() => import("./work-items-page").then((m) => ({ default: m.WorkItemsPage })))

function IssuesRailPage(props: PageProps) {
  return (
    <Suspense fallback={null}>
      <LazyWorkItemsPage
        orchestrator={props.orchestrator}
        focused={props.focused}
        onClose={props.onClose}
        {...(props.selectedTask ? { focusRepo: props.selectedTask.repo } : {})}
        onOpenTask={props.onOpenTask}
      />
    </Suspense>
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
        return IssuesRailPage
      },
    },
  ],
}
