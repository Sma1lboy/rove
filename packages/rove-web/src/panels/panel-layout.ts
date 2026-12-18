import type { TaskRow } from "rove-bridge/protocol"
import { CELL_PX, MIN_WORKSPACE_WIDTH } from "../shell/layout.ts"
import { createStore } from "../store.ts"
import { dragLayout, slideLayout } from "../ui.ts"
import { PANEL_KINDS, type PanelKind } from "./panel-model.ts"

export const LAUNCHED_KINDS = ["chat", ...PANEL_KINDS.filter((kind) => kind !== "chat")] as const
export type NarrowView = "terminal" | PanelKind
export const narrowView = createStore<NarrowView>("terminal")

/** A phone chat waits at its engine's own menu: the terminal key row takes the tab bar's place to answer it. */
export const chatAtMenu = (task: TaskRow | null | undefined, tabId: string | null, view: NarrowView): boolean =>
  !!task && view === "chat" && tabId !== null && task.tabStatus?.[tabId]?.kind === "needs-input"

const PHONE_VIEW_KEY = "rove.web.phoneView"
const PHONE_VIEW_KEPT = 200

const storage = (): Storage | null => (typeof localStorage === "undefined" ? null : localStorage)

function phoneViews(): Record<string, NarrowView> {
  try {
    const saved: unknown = JSON.parse(storage()?.getItem(PHONE_VIEW_KEY) ?? "{}")
    return saved && typeof saved === "object" ? (saved as Record<string, NarrowView>) : {}
  } catch {
    return {}
  }
}

export function openNarrowView(taskId: string | null, tabId: string | null): void {
  narrowView.set((taskId && tabId && phoneViews()[`${taskId}::${tabId}`]) || "terminal")
}

export function pickNarrowView(taskId: string, tabId: string | null, view: NarrowView): void {
  narrowView.set(view)
  if (!tabId) return
  const key = `${taskId}::${tabId}`
  const { [key]: _old, ...rest } = phoneViews()
  const kept = Object.entries({ ...rest, [key]: view }).slice(-PHONE_VIEW_KEPT)
  storage()?.setItem(PHONE_VIEW_KEY, JSON.stringify(Object.fromEntries(kept)))
}

export const PANEL_MIN_PX = 280
const PANEL_WIDTH_KEY = "rove.web.panelWidth"
const PANEL_OPEN_KEY = "rove.web.panelOpen"

export const PANEL_BOT_PX = 380
storage()?.removeItem(PANEL_WIDTH_KEY)
export const panelWidth = createStore<number | null>(null)
panelWidth.subscribe(slideLayout)

export const panelOpen = createStore<boolean>(storage()?.getItem(PANEL_OPEN_KEY) === "1")
panelOpen.subscribe(() => storage()?.setItem(PANEL_OPEN_KEY, panelOpen.get() ? "1" : "0"))

export const panelExpanded = createStore<boolean>(false)
let expandSnapFrame = 0
panelExpanded.subscribe(() => {
  dragLayout(true)
  if (typeof requestAnimationFrame === "function") {
    cancelAnimationFrame(expandSnapFrame)
    expandSnapFrame = requestAnimationFrame(() => {
      expandSnapFrame = requestAnimationFrame(() => {
        expandSnapFrame = 0
        dragLayout(false)
      })
    })
  } else {
    dragLayout(false)
  }
})
panelOpen.subscribe(() => {
  if (!panelOpen.get()) panelExpanded.set(false)
})

export function clampPanelWidth(px: number, railPx: number, viewport = window.innerWidth): number {
  const max = Math.max(PANEL_MIN_PX, viewport - railPx - MIN_WORKSPACE_WIDTH * CELL_PX)
  return Math.max(PANEL_MIN_PX, Math.min(max, Math.round(px)))
}
