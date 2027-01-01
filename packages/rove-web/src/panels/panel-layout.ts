import type { TaskRow } from "rove-bridge/protocol"
import { beforeLayer } from "../shell/back/layers.ts"
import { returnedPlace } from "../shell/layout.ts"
import { tabAtMenu } from "../split/tab-at-menu.ts"
import { createStore } from "../store.ts"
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
let homeView: NarrowView = "terminal"

function viewOf(taskId: string | null, tabId: string | null, chatFirst: boolean): NarrowView {
  if (!taskId || !tabId) return "terminal"
  if (returned?.taskId !== taskId || returned.tabId !== tabId) returned = null
  const views: readonly NarrowView[] = ["terminal", ...LAUNCHED_KINDS]
  return views.find((view) => view === returned?.view) ?? phoneViews()[`${taskId}::${tabId}`] ?? home(chatFirst)
}

export function openNarrowView(taskId: string | null, tabId: string | null, chatFirst = false): void {
  onScreen = { taskId, tabId }
  homeView = home(chatFirst)
  const view = viewOf(taskId, tabId, chatFirst)
  reopened.set(view === "browser")
  forgetTrail()
  narrowView.set(view)
  forgetTrail()
}

export function settleNarrowView(taskId: string, tabId: string, chatFirst: boolean): void {
  if (onScreen?.taskId !== taskId || onScreen.tabId !== tabId) return
  homeView = home(chatFirst)
  if (!isMain(narrowView.get()) || phoneViews()[`${taskId}::${tabId}`]) return
  narrowView.set(homeView)
}

export function answerInTerminal(taskId: string): void {
  const { [`${taskId}::${tabShown(taskId)}`]: _, ...rest } = phoneViews()
  storage()?.setItem(PHONE_VIEW_KEY, JSON.stringify(rest))
  narrowView.set("terminal")
}

const tabShown = (taskId: string): string | null => (onScreen?.taskId === taskId ? onScreen.tabId : null)

function mainView(taskId: string, bot: boolean): NarrowView {
  const main = trail.find(isMain) ?? phoneViews()[mainKey(`${taskId}::${tabShown(taskId)}`)]
  if (bot) return "terminal"
  return isMain(main) ? main : homeView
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
  keepView(taskId, tabShown(taskId), view, false)
}

export function pickNarrowView(taskId: string, tabId: string | null, view: NarrowView): void {
  narrowView.set(view)
  trail = trail.filter(isMain)
  keepView(taskId, tabId, view)
}

export function leaveView(taskId: string, bot: boolean): void {
  if (!isMain(narrowView.get())) keepView(taskId, tabShown(taskId), mainView(taskId, bot), false)
}

export function narrowToMain(taskId: string, bot: boolean): void {
  const view = mainView(taskId, bot)
  narrowView.set(view)
  trail = []
  keepView(taskId, tabShown(taskId), view, false)
}

const mainKey = (key: string): string => `${key}::main`

function keepView(taskId: string, tabId: string | null, view: NarrowView, picked = true): void {
  reopened.set(false)
  returned = null
  if (!tabId) return
  const key = `${taskId}::${tabId}`
  const { [key]: old, [mainKey(key)]: before, ...rest } = phoneViews()
  const main = isMain(old) ? old : before
  const shown = isMain(view) && !picked ? main : view
  const now = {
    ...(main && !isMain(view) ? { [mainKey(key)]: main } : {}),
    ...(shown ? { [key]: shown } : {}),
  }
  const kept = Object.entries({ ...rest, ...now }).slice(-PHONE_VIEW_KEPT)
  storage()?.setItem(PHONE_VIEW_KEY, JSON.stringify(Object.fromEntries(kept)))
}

export function forgetPicks(picked: "terminal" | "chat"): void {
  const kept = Object.entries(phoneViews()).filter(([, view]) => view !== picked)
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
