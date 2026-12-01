export type SidebarNav = "terminal" | (string & {})

export const PAGE_ACTIONS = ["kanban.open", "automations.open", "workItems.open"] as const
export type PageAction = (typeof PAGE_ACTIONS)[number]

export function isPageAction(value: string): value is PageAction {
  return (PAGE_ACTIONS as readonly string[]).includes(value)
}

export function focusPaneForNav(nav: SidebarNav): "sidebar" | "workspace" {
  return nav === "terminal" ? "sidebar" : "workspace"
}
