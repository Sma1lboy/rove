import type { TaskRow } from "rove-bridge/protocol"
import { CELL_PX, MIN_WORKSPACE_WIDTH } from "../shell/layout.ts"
import { tabAtMenu } from "../split/tab-at-menu.ts"
import { createStore } from "../store.ts"
import { dragLayout } from "../ui.ts"
import { PANEL_KINDS, type PanelKind } from "./panel-model.ts"

export const LAUNCHED_KINDS = ["chat", ...PANEL_KINDS.filter((kind) => kind !== "chat")] as const
export type NarrowView = "terminal" | PanelKind
export const narrowView = createStore<NarrowView>("terminal")
export const chatAtMenu = (task: TaskRow | null | undefined, tabId: string | null, view: NarrowView): boolean =>
  view === "chat" && tabAtMenu(task, tabId)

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

interface Shown {
  readonly taskId: string | null
  readonly tabId: string | null
}

export const reopened = createStore(false)
let onScreen: Shown | null = null

export function openNarrowView(taskId: string | null, tabId: string | null): void {
  onScreen = { taskId, tabId }
  const view = (taskId && tabId && phoneViews()[`${taskId}::${tabId}`]) || "terminal"
  reopened.set(view === "browser")
  narrowView.set(view)
}

export function narrowTo(taskId: string, view: NarrowView): void {
  pickNarrowView(taskId, onScreen?.taskId === taskId ? onScreen.tabId : null, view)
}

export function pickNarrowView(taskId: string, tabId: string | null, view: NarrowView): void {
  reopened.set(false)
  narrowView.set(view)
  if (!tabId) return
  const key = `${taskId}::${tabId}`
  const { [key]: _old, ...rest } = phoneViews()
  const kept = Object.entries({ ...rest, [key]: view }).slice(-PHONE_VIEW_KEPT)
  storage()?.setItem(PHONE_VIEW_KEY, JSON.stringify(Object.fromEntries(kept)))
}

export function followNarrowView(last: Shown, next: Shown): void {
  if (next.taskId === last.taskId && next.tabId === last.tabId) return
  const view = narrowView.get()
  const tabArrived = next.taskId === last.taskId && !last.tabId
  if (next.taskId && tabArrived && view !== "terminal") {
    onScreen = next
    narrowTo(next.taskId, view)
  } else openNarrowView(next.taskId, next.tabId)
}

export const PANEL_MIN_PX = 280
const PANEL_WIDTH_KEY = "rove.web.panelWidth"
const PANEL_OPEN_KEY = "rove.web.panelOpen"

export const PANEL_BOT_PX = 380
storage()?.removeItem(PANEL_WIDTH_KEY)
export const panelDrag = createStore<{ readonly taskId: string; readonly px: number } | null>(null)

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

export const panelWidthCss = (px: number | string): string =>
  `max(${PANEL_MIN_PX}px, min(${typeof px === "number" ? `${px}px` : px}, ` +
  `calc(100% - var(--rail-w) - ${MIN_WORKSPACE_WIDTH * CELL_PX}px)))`

export function clampPanelWidth(px: number, railPx: number, viewport = window.innerWidth): number {
  const max = Math.max(PANEL_MIN_PX, viewport - railPx - MIN_WORKSPACE_WIDTH * CELL_PX)
  return Math.max(PANEL_MIN_PX, Math.min(max, Math.round(px)))
}
