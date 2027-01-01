import { openBehind } from "../browser/browser-tabs.ts"
import { fileAddress } from "../browser/browser-url.ts"
import type { PanelKind } from "./panel-model.ts"
import { type TaskPanel, editBrowser, rereadFile, restoreDiff, showBrowser, showFile, showKind } from "./panel-model.ts"

export interface PanelPush {
  readonly taskId: string
  readonly view: PanelKind
  readonly url?: string
  readonly path?: string
  readonly reload?: true
  readonly newTab?: boolean
  readonly at: number
}

export const PANEL_VIEWS: readonly PanelKind[] = ["files", "diff", "browser"]

export function isPanelPush(data: unknown): data is PanelPush {
  if (!data || typeof data !== "object") return false
  const p = data as Record<string, unknown>
  return (
    typeof p.taskId === "string" &&
    p.taskId !== "" &&
    PANEL_VIEWS.some((view) => view === p.view) &&
    typeof p.at === "number" &&
    (p.url === undefined || typeof p.url === "string") &&
    (p.path === undefined || typeof p.path === "string")
  )
}

export function panelFields(layout: { narrow: boolean; panelOpen: boolean; closed?: readonly PanelKind[] }) {
  return layout.narrow
    ? { panel: false, panelOpen: false, narrow: true }
    : {
        panel: true,
        panelOpen: layout.panelOpen,
        narrow: false,
        ...(layout.closed?.length ? { panelClosed: layout.closed } : {}),
      }
}

export interface PanelPlan {
  readonly tab: PanelKind
  readonly url?: string
  readonly path?: string
  readonly reload?: true
  readonly newTab?: true
  readonly show: boolean
}

export function planPanelPush(push: PanelPush, here: { taskId: string | null; narrow: boolean }): PanelPlan {
  const tab: PanelKind = push.path ? (push.view === "files" ? "browser" : "diff") : push.view
  return {
    tab,
    ...(push.view === "browser" && push.url ? { url: push.url } : {}),
    ...(push.view !== "browser" && push.path ? { path: push.path } : {}),
    ...(push.reload ? { reload: true as const } : {}),
    ...(push.newTab ? { newTab: true as const } : {}),
    show: !push.reload && here.taskId === push.taskId && !here.narrow,
  }
}

export function applyBehind(panel: TaskPanel, plan: PanelPlan): TaskPanel {
  const address = plan.url ?? (plan.tab === "browser" && plan.path ? fileAddress(plan.path) : null)
  return address ? editBrowser(panel, (col) => openBehind(col, address)) : panel
}

export function applyPlan(panel: TaskPanel, plan: PanelPlan, at: number): TaskPanel {
  if (plan.reload) return plan.path ? rereadFile(panel, plan.path, at) : panel
  if (plan.url) return showBrowser(panel, plan.url, plan.newTab ? { newTab: true } : undefined)
  if (plan.path)
    return plan.tab === "browser"
      ? showFile(panel, plan.path, at)
      : restoreDiff(panel, { kind: "diff", path: plan.path, scope: "working", auto: true, at })
  return showKind(panel, plan.tab)
}
