import { NARROW_BREAKPOINT, narrowSurface } from "@sma1lboy/rove-core/lib/pure/display/narrow-mode.ts"
import { useSyncExternalStore } from "react"
import { chatLeftOpen, resumesChat } from "../rail/phone-return.ts"
import { createStore } from "../store.ts"
import {
  type PageId,
  SELECTION_KEY,
  botGroupFocus,
  closeDialog,
  compareGroup,
  connectorFocus,
  dismissSessionAction,
  page,
  sessionsRepo,
  sessionsSearch,
  sessionsTab,
  settingsAt,
  spaceFocus,
} from "../ui.ts"
import { loadStoredSelection } from "./boot/boot-cache.ts"

export const CELL_PX = 8
export const MIN_WORKSPACE_WIDTH = 40
const NARROW_QUERY = `(max-width: ${NARROW_BREAKPOINT * CELL_PX - 1}px)`

const reopensChat =
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia(NARROW_QUERY).matches &&
  (page.get() === "inbox" ||
    page.get() === "more" ||
    resumesChat(chatLeftOpen(), {
      page: page.get(),
      group: botGroupFocus.get(),
      taskId: loadStoredSelection(SELECTION_KEY).taskId,
    }))

export const narrowPane = createStore<"sidebar" | "workspace">(reopensChat ? "workspace" : "sidebar")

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
export function openSpace(space: string): void {
  spaceFocus.set(space)
  openPage("space")
}

export function openSpaceFromLink(): void {
  const url = new URL(window.location.href)
  const space = url.searchParams.get("space")
  if (!space) return
  url.searchParams.delete("space")
  history.replaceState(history.state, "", url)
  openSpace(space)
}
export function openCompare(groupId: string): void {
  compareGroup.set(groupId)
  openPage("compare")
}
export function openSessions(repo: string, tab: "active" | "archived" = "active", search = false): void {
  sessionsSearch.set(search)
  sessionsRepo.set(repo)
  sessionsTab.set(tab)
  openPage("sessions")
}

const narrowMedia = (): MediaQueryList => window.matchMedia(NARROW_QUERY)
export const isNarrow = (): boolean => narrowMedia().matches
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
