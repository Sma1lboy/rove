/** @jsxImportSource @opentui/react */

import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { Suspense, lazy } from "react"
import { type PageEntry, type PageProps, setPageSource } from "./registry"

const LazyAutomationsPage = lazy(() =>
  import("../component/automations-page").then((m) => ({ default: m.AutomationsPage })),
)

function RoutinesRailPage(props: PageProps) {
  return (
    <Suspense fallback={null}>
      <LazyAutomationsPage
        orchestrator={props.orchestrator}
        focused={props.focused}
        {...(props.selectedTask ? { focusRepo: props.selectedTask.repo } : {})}
        onClose={props.onClose}
        onOpenTask={props.onOpenTask}
      />
    </Suspense>
  )
}

export const CORE_PAGES: readonly PageEntry[] = [
  {
    id: "automations",
    title: () => t("tasks.nav.automations"),
    order: 20,
    action: "automations.open",
    component: RoutinesRailPage,
  },
]

export function registerCorePages(): void {
  setPageSource("core", CORE_PAGES)
}
