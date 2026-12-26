import type { TaskRow } from "rove-bridge/protocol"
import { keepOwnTab, ownTab } from "../lib/kept/own-tab.ts"
import { beforeLayer } from "../shell/back/layers.ts"
import { CELL_PX, MIN_WORKSPACE_WIDTH, returnedPlace } from "../shell/layout.ts"
import { tabAtMenu } from "../split/tab-at-menu.ts"
import { createStore } from "../store.ts"
import { dragLayout } from "../ui.ts"
import { PANEL_KINDS, type PanelKind } from "./panel-model.ts"

export const LAUNCHED_KINDS = ["chat", ...PANEL_KINDS.filter((kind) => kind !== "chat")] as const
export type NarrowView = "terminal" | PanelKind
export const narrowView = createStore<NarrowView>("terminal")
export const chatAtMenu = (task: TaskRow | null | undefined, tabId: string | null, view: NarrowView): boolean =>
  view === "chat" && tabAtMenu(task, tabId)

export const isMain = (view: NarrowView | undefined): view is "terminal" | "chat" =>
  view === "terminal" || view === "chat"
let trail: readonly NarrowView[] = []
let straight = false
let lastView = narrowView.get()
narrowView.subscribe(() => {
  const view = narrowView.get()
  if (view === lastView) return
  trail = isMain(view) ? [] : [...trail.filter((past) => past !== view && past !== lastView), lastView]
  straight = false
  lastView = view
})

const setView = narrowView.set.bind(narrowView)
narrowView.set = (next) => {
  if (next !== narrowView.get() && !isMain(next)) {
    const future = Math.max(1, [...trail.filter((past) => past !== next && past !== lastView), lastView].length)
    for (let i = viewDepth(); i < future; i++) if (!beforeLayer()) break
  }
  setView(next)
}

export function forgetTrail(): void {
  trail = []
  straight = false
}
export function openedByPage(): void {
  straight = true
}
export const isOpenedByPage = (): boolean => straight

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

const home = (chatFirst: boolean): NarrowView => (chatFirst ? "chat" : "terminal")

export const reopened = createStore(false)
let onScreen: Shown | null = null
let returned = returnedPlace

function viewOf(taskId: string | null, tabId: string | null, chatFirst: boolean): NarrowView {
  if (!taskId || !tabId) return "terminal"
  if (returned?.taskId !== taskId || returned.tabId !== tabId) returned = null
  const views: readonly NarrowView[] = ["terminal", ...LAUNCHED_KINDS]
  return views.find((view) => view === returned?.view) ?? phoneViews()[`${taskId}::${tabId}`] ?? home(chatFirst)
}

export function openNarrowView(taskId: string | null, tabId: string | null, chatFirst = false): void {
  onScreen = { taskId, tabId }
  const view = viewOf(taskId, tabId, chatFirst)
  reopened.set(view === "browser")
  forgetTrail()
  narrowView.set(view)
  forgetTrail()
}

const tabShown = (taskId: string): string | null => (onScreen?.taskId === taskId ? onScreen.tabId : null)

function mainView(taskId: string, bot: boolean): NarrowView {
  const main = trail.find(isMain) ?? phoneViews()[mainKey(`${taskId}::${tabShown(taskId)}`)]
  return !bot && isMain(main) ? main : "terminal"
}

export function viewBehind(taskId: string, bot: boolean): NarrowView | null {
  if (isMain(narrowView.get())) return null
  return trail.at(-1) ?? mainView(taskId, bot)
}

export function viewDepth(): number {
  return isMain(narrowView.get()) ? 0 : Math.max(1, trail.length)
}

export function narrowTo(taskId: string, view: NarrowView): void {
  narrowView.set(view)
  keepView(taskId, tabShown(taskId), view)
}

export function narrowBackTo(taskId: string, view: NarrowView): void {
  const left = trail.slice(0, -1)
  narrowView.set(view)
  trail = left
  keepView(taskId, tabShown(taskId), view)
}

export function pickNarrowView(taskId: string, tabId: string | null, view: NarrowView): void {
  narrowView.set(view)
  trail = trail.filter(isMain)
  keepView(taskId, tabId, view)
}

export function leaveView(taskId: string, bot: boolean): void {
  if (!isMain(narrowView.get())) keepView(taskId, tabShown(taskId), mainView(taskId, bot))
}

const mainKey = (key: string): string => `${key}::main`

function keepView(taskId: string, tabId: string | null, view: NarrowView): void {
  reopened.set(false)
  returned = null
  if (!tabId) return
  const key = `${taskId}::${tabId}`
  const { [key]: old, [mainKey(key)]: before, ...rest } = phoneViews()
  const main = isMain(old) ? old : (before ?? trail.find(isMain))
  const now = isMain(view) || !main ? { [key]: view } : { [mainKey(key)]: main, [key]: view }
  const kept = Object.entries({ ...rest, ...now }).slice(-PHONE_VIEW_KEPT)
  storage()?.setItem(PHONE_VIEW_KEY, JSON.stringify(Object.fromEntries(kept)))
}

export function forgetTerminalPicks(): void {
  const kept = Object.entries(phoneViews()).filter(([, view]) => view !== "terminal")
  storage()?.setItem(PHONE_VIEW_KEY, JSON.stringify(Object.fromEntries(kept)))
}

export function followNarrowView(last: Shown, next: Shown, chatFirst = false): void {
  if (next.taskId === last.taskId && next.tabId === last.tabId) return
  const view = narrowView.get()
  const tabArrived = next.taskId === last.taskId && !last.tabId
  if (next.taskId && tabArrived && view !== "terminal") {
    onScreen = next
    narrowTo(next.taskId, view)
  } else openNarrowView(next.taskId, next.tabId, chatFirst)
}

export const PANEL_MIN_PX = 280
const PANEL_WIDTH_KEY = "rove.web.panelWidth"
const PANEL_OPEN_KEY = "rove.web.panelOpen"

export const PANEL_BOT_PX = 380
storage()?.removeItem(PANEL_WIDTH_KEY)
export const panelDrag = createStore<{ readonly taskId: string; readonly px: number } | null>(null)

export const panelOpen = createStore<boolean>(ownTab(PANEL_OPEN_KEY) === "1")
panelOpen.subscribe(() => keepOwnTab(PANEL_OPEN_KEY, panelOpen.get() ? "1" : "0"))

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
