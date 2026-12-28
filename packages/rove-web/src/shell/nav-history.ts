import type { TaskRow } from "rove-bridge/protocol"
import { openGroup } from "../bots/bot-groups.ts"
import { chatsAsBot } from "../bots/bots.ts"
import { t } from "../i18n/index.ts"
import { leaveField } from "../keys/esc-interrupt.ts"
import { workspaceText } from "../keys/keymap-text.ts"
import { everyRow, rowOf } from "../lib/every-row.ts"
import { worktreeGone } from "../lib/optimistic.ts"
import type { AppModel } from "../model.ts"
import { isMain, isOpenedByPage, leaveView, narrowBackTo, viewBehind } from "../panels/panel-layout.ts"
import { railFolded } from "../rail/rail-layout.ts"
import type { SettingsSection } from "../settings/settings-sections.ts"
import { createStore } from "../store.ts"
import {
  type NewSessionStart,
  type PageId,
  botGroupFocus,
  launchFocus,
  newSession,
  page,
  settingsAt,
  spaceFocus,
  spaceSession,
  temporarySession,
} from "../ui.ts"
import { keepPlaces, keptPlaces } from "./back/kept-places.ts"
import { withoutLayerPush } from "./back/layers.ts"
import { backToTasks, isNarrow, narrowPane, openPage, openSpace } from "./layout.ts"

export type NavPlace =
  | { readonly kind: "task"; readonly taskId: string; readonly tabId: string | null }
  | { readonly kind: "page"; readonly id: PageId; readonly space?: string; readonly session?: string }
  | { readonly kind: "new"; readonly start: NewSessionStart }
  | { readonly kind: "settings"; readonly section: SettingsSection }

const MAX = 50

export function samePlace(a: NavPlace, b: NavPlace): boolean {
  if (a.kind === "task" && b.kind === "task") return a.taskId === b.taskId
  if (a.kind === "page" && b.kind === "page") return a.id === b.id && a.space === b.space && a.session === b.session
  if (a.kind === "settings" && b.kind === "settings") return true
  return a.kind === "new" && b.kind === "new" && !temporarySession(a.start) && !temporarySession(b.start)
}

export interface NavState {
  readonly entries: readonly NavPlace[]
  readonly at: number
}

export const emptyNav: NavState = { entries: [], at: -1 }

export function visit(state: NavState, place: NavPlace): NavState {
  const here = state.entries[state.at]
  if (here?.kind === "new" && temporarySession(here.start)) {
    const entries = state.entries.slice(0, state.at)
    return visit({ entries, at: entries.length - 1 }, place)
  }
  if (here && samePlace(here, place)) {
    const entries = [...state.entries]
    entries[state.at] = place
    return { entries, at: state.at }
  }
  const entries = [...state.entries.slice(0, state.at + 1), place].slice(-MAX)
  return { entries, at: entries.length - 1 }
}

export function step(state: NavState, dir: -1 | 1, live: (place: NavPlace) => boolean | null): number {
  const here = state.entries[state.at]
  for (let i = state.at + dir; i >= 0 && i < state.entries.length; i += dir) {
    const place = state.entries[i]
    const open = place && live(place)
    if (open === null) return -1
    if (open && !(here && samePlace(here, place))) return i
  }
  return -1
}

const onPhone = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && isNarrow()
const startsOnList = onPhone() && narrowPane.get() === "sidebar"

export const navState = createStore<NavState>((startsOnList ? null : keptPlaces()) ?? emptyNav)
navState.subscribe(() => keepPlaces(navState.get()))

function currentSettings() {
  const at = settingsAt.get()
  if (!at) return null
  return onPhone() ? null : at
}

function currentPlace(model: AppModel): NavPlace | null {
  const at = currentSettings()
  if (at) return { kind: "settings", section: at.section }
  const id = page.get()
  const space = id === "space" ? spaceFocus.get() : null
  const session = space ? spaceSession.get() : null
  if (id) return { kind: "page", id, ...(space ? { space } : {}), ...(session ? { session } : {}) }
  const start = newSession.get()
  if (start) return { kind: "new", start }
  const { taskId, tabId } = model.selection.get()
  return taskId ? { kind: "task", taskId, tabId } : null
}

export function isLive(model: AppModel, place: NavPlace): boolean | null {
  if (place.kind === "new") return !temporarySession(place.start)
  if (place.kind !== "task") return true
  if (!model.hasLiveTasks()) return null
  const task = everyRow(model).find((row) => row.id === place.taskId)
  return task !== undefined && !task.deleting
}

let traversing = false
let tracked: AppModel | null = null

const TAB_PAGES: readonly PageId[] = ["bots", "inbox", "more"]

export function fromTab(): "inbox" | "more" | "sessions" | null {
  const { entries, at } = navState.get()
  const here = entries[at]
  const prev = entries[at - 1]
  if (prev?.kind !== "page" || (prev.id !== "inbox" && prev.id !== "more" && prev.id !== "sessions")) return null
  return here?.kind === "page" && TAB_PAGES.includes(here.id) ? null : prev.id
}

function rowOnScreen(model: AppModel): TaskRow | undefined {
  const place = currentPlace(model)
  if (place?.kind !== "task" || botGroupFocus.get() || launchFocus.get() || model.preparing.get()) return undefined
  const row = rowOf(model, place.taskId)
  return row && !row.archived && !row.machine?.stale && !worktreeGone(row) ? row : undefined
}

function behind(): { readonly label: string; readonly open: () => void } | null {
  const model = tracked
  if (!model) return null
  const row = rowOnScreen(model)
  const leave = () => row && leaveView(row.id, chatsAsBot(row))
  const origin = linkOrigin(model)
  if (origin) {
    const title = "group" in origin ? t("rail.tabs.bots") : rowOf(model, origin.taskId)?.title
    const open = () => {
      leave()
      returnToLink(model, origin)
    }
    return { label: title || workspaceText("narrowBack"), open }
  }
  const prev = navState.get().entries[navState.get().at - 1]
  const session = page.get() === "space" ? spaceSession.get() : null
  if (session && prev?.kind === "task" && prev.taskId === session)
    return { label: rowOf(model, session)?.label ?? workspaceText("narrowBack"), open: () => go(model, -1) }
  const tab = fromTab()
  const view = row && !(tab && isOpenedByPage()) && viewBehind(row.id, chatsAsBot(row))
  if (row && view)
    return { label: isMain(view) ? row.label : t(`panel.${view}`), open: () => narrowBackTo(row.id, view) }
  if (!tab) return null
  const open = () => {
    leave()
    go(model, -1)
  }
  return { label: t(`rail.tabs.${tab}`), open }
}

export const narrowBack = (): void => (behind()?.open ?? backToTasks)()
export const backsToList = (): boolean => behind() === null
export const backLabel = (): string => behind()?.label ?? workspaceText("narrowBack")

export function trackNav(model: AppModel): () => void {
  tracked = model
  let queued = false
  const record = () => {
    if (queued) return
    queued = true
    queueMicrotask(() => {
      queued = false
      if (traversing) return
      const place = currentPlace(model)
      if (place) navState.set(visit(navState.get(), place))
    })
  }
  record()
  const offs = [
    model.selection.subscribe(record),
    page.subscribe(record),
    spaceFocus.subscribe(record),
    spaceSession.subscribe(record),
    newSession.subscribe(record),
    settingsAt.subscribe(record),
    narrowPane.subscribe(() => {
      if (onPhone() && narrowPane.get() === "sidebar" && page.get() === null) navState.set(emptyNav)
    }),
  ]
  return () => {
    for (const off of offs) off()
  }
}

export function go(model: AppModel, dir: -1 | 1): void {
  const state = navState.get()
  const to = step(state, dir, (place) => isLive(model, place))
  const place = state.entries[to]
  if (!place) return
  traversing = true
  withoutLayerPush(() => {
    if (place.kind === "settings") {
      if (railFolded.get()) railFolded.set(false)
      settingsAt.set({ section: place.section })
    } else if (place.kind === "task") {
      settingsAt.set(null)
      page.set(null)
      newSession.set(null)
      leaveField()
      model.select(place.taskId, place.tabId)
    } else if (place.kind === "page") {
      settingsAt.set(null)
      newSession.set(null)
      if (place.space) openSpace(place.space, place.session)
      else openPage(place.id)
    } else {
      settingsAt.set(null)
      page.set(null)
      newSession.set(place.start)
    }
    navState.set({ entries: state.entries, at: to })
  })
  queueMicrotask(() => {
    traversing = false
  })
}

type Origin = { readonly taskId: string; readonly tabId: string | null } | { readonly group: string }

export const linkBack = createStore<{ readonly to: string; readonly origin: Origin } | null>(null)

export function followLinkTo(model: AppModel, to: string): void {
  const here = model.selection.get()
  const group = page.get() === "bots" ? botGroupFocus.get() : null
  if (!group && here.taskId === to) return
  const origin: Origin | null = group ? { group } : here.taskId ? { taskId: here.taskId, tabId: here.tabId } : null
  if (group) page.set(null)
  model.select(to)
  if (!origin) return
  linkBack.set({ to, origin })
  const off = model.selection.subscribe(() => {
    if (model.selection.get().taskId === to && page.get() === null) return
    if (linkBack.get()?.to === to) linkBack.set(null)
    off()
  })
}

function linkOrigin(model: AppModel): Origin | null {
  const link = linkBack.get()
  return link && page.get() === null && model.selection.get().taskId === link.to ? link.origin : null
}

function returnToLink(model: AppModel, origin: Origin): void {
  linkBack.set(null)
  if ("group" in origin) openGroup(origin.group)
  else model.select(origin.taskId, origin.tabId)
}
