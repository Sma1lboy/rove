/** @jsxImportSource @opentui/react */

import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { lazyPage } from "../lib/lazy-page"
import { type PageEntry, type PageProps, setPageSource } from "./registry"

const LazyAutomationsPage = lazyPage(() => import("../component/automations-page").then((m) => m.AutomationsPage))

function RoutinesRailPage(props: PageProps) {
  return (
    <LazyAutomationsPage
      orchestrator={props.orchestrator}
      focused={props.focused}
      {...(props.selectedTask ? { focusRepo: props.selectedTask.repo } : {})}
      onClose={props.onClose}
      onOpenTask={props.onOpenTask}
    />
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
