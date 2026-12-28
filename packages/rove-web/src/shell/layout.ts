import { NARROW_BREAKPOINT, narrowSurface } from "@sma1lboy/rove-core/lib/pure/display/narrow-mode.ts"
import { useSyncExternalStore } from "react"
import { t } from "../i18n/index.ts"
import { chatLeftOpen, forgetOnceSteady, opensAgain, placeLeft, resumesChat } from "../rail/phone-return.ts"
import { createStore } from "../store.ts"
import {
  type PageId,
  SELECTION_KEY,
  botGroupFocus,
  closeDialog,
  compareGroup,
  connectorFocus,
  dismissSessionAction,
  newSession,
  page,
  sessionsQuery,
  sessionsRepo,
  sessionsSearch,
  sessionsTab,
  settingsAt,
  spaceFocus,
  spaceSession,
  toast,
} from "../ui.ts"
import { beforeLayer, layerDepth, takePrePushed } from "./back/layers.ts"
import { loadStoredSelection } from "./boot/boot-cache.ts"

export const CELL_PX = 8
export const MIN_WORKSPACE_WIDTH = 40
const NARROW_QUERY = `(max-width: ${NARROW_BREAKPOINT * CELL_PX - 1}px)`

const LINKS = ["task", "prompt", "space"]
const openedByLink = (): boolean => {
  const asked = new URLSearchParams(window.location?.search)
  return LINKS.some((name) => asked.has(name))
}

const leftAway =
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia(NARROW_QUERY).matches &&
  !openedByLink() &&
  (page.get() === "inbox" ||
    page.get() === "more" ||
    resumesChat(chatLeftOpen(), {
      page: page.get(),
      group: botGroupFocus.get(),
      taskId: loadStoredSelection(SELECTION_KEY).taskId,
    }))
const reopensChat = leftAway && opensAgain()
if (reopensChat) forgetOnceSteady()
else if (leftAway) page.set(null)
let returning = reopensChat && page.get() === null ? loadStoredSelection(SELECTION_KEY).taskId : null
const left = returning === null ? null : placeLeft()
export const returnedPlace = left?.taskId === returning ? left : null

export const narrowPane = createStore<"sidebar" | "workspace">(reopensChat ? "workspace" : "sidebar")

export function settleReturn(live: readonly { readonly id: string; readonly deleting?: boolean }[]): void {
  const taskId = returning
  returning = null
  if (taskId === null || page.get() !== null || newSession.get() !== null) return
  if (loadStoredSelection(SELECTION_KEY).taskId !== taskId) return
  if (!live.some((task) => task.id === taskId && !task.deleting)) narrowPane.set("sidebar")
}

export const listReturns = createStore(0)
let lastPane = narrowPane.get()
narrowPane.subscribe(() => {
  const pane = narrowPane.get()
  if (pane === "sidebar") dismissSessionAction()
  if (lastPane === "workspace" && pane === "sidebar") listReturns.set(listReturns.get() + 1)
  lastPane = pane
})

export const enterWorkspace = (): void => narrowPane.set("workspace")
export const backToTasks = (): void => narrowPane.set("sidebar")
export function openPage(id: PageId): void {
  if (isNarrow() && !takePrePushed() && page.get() !== id) {
    const depth = layerDepth()
    const root = id === "inbox" || id === "more" || id === "bots"
    const hereTab = page.get() === "inbox" || page.get() === "more"
    if (depth === 0 || (!root && depth === 1 && hereTab)) beforeLayer()
  }
  settingsAt.set(null)
  botGroupFocus.set(null)
  page.set(id)
  enterWorkspace()
}
export function openConnectors(focus?: string): void {
  connectorFocus.set(focus ?? null)
  closeDialog()
  openPage("connectors")
}
export function openSpace(space: string, session?: string): void {
  spaceSession.set(session ?? null)
  spaceFocus.set(space)
  openPage("space")
}

function takeSpaceFromLink(): string | null {
  const url = new URL(window.location.href)
  const space = url.searchParams.get("space")
  if (!space) return null
  url.searchParams.delete("space")
  url.searchParams.delete("on")
  history.replaceState(history.state, "", url)
  return space
}

export const spaceElsewhere = createStore(false)

export function refuseSpaceFromLink(): void {
  if (takeSpaceFromLink() === spaceFocus.get() && page.get() === "space") page.set(null)
  spaceElsewhere.set(true)
}

export function openSpaceFromLink(): void {
  if (spaceElsewhere.get()) {
    spaceElsewhere.set(false)
    toast(t("spaces.elsewhere"))
  }
  const space = takeSpaceFromLink()
  if (space) openSpace(space)
}
export function openCompare(groupId: string): void {
  compareGroup.set(groupId)
  openPage("compare")
}
export function openSessions(repo: string, tab: "active" | "archived" = "active", search = false): void {
  sessionsSearch.set(search)
  sessionsQuery.set("")
  sessionsRepo.set(repo)
  sessionsTab.set(tab)
  openPage("sessions")
}

const narrowMedia = (): MediaQueryList => window.matchMedia(NARROW_QUERY)
export const isNarrow = (): boolean =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && narrowMedia().matches
export const onNarrowChange = (listener: () => void): (() => void) => {
  const query = narrowMedia()
  query.addEventListener("change", listener)
  return () => query.removeEventListener("change", listener)
}

export function useNarrow(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const query = narrowMedia()
      query.addEventListener("change", notify)
      return () => query.removeEventListener("change", notify)
    },
    () => narrowMedia().matches,
    () => false,
  )
}

export function taskOnScreen(surface: "sidebar" | "content" | null, page: boolean, preparing: boolean): boolean {
  return !preparing && !page && surface !== "sidebar"
}

export function surfaceFor(pane: "sidebar" | "workspace", hasTask: boolean, hasPage: boolean): "sidebar" | "content" {
  return narrowSurface({ focusedPane: pane, hasSelection: hasTask, hasOpenPage: hasPage })
}
