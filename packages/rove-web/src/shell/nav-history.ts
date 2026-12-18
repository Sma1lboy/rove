import { openGroup } from "../bots/bot-groups.ts"
import type { AppModel } from "../model.ts"
import { railFolded } from "../rail/rail-layout.ts"
import type { SettingsSection } from "../settings/settings-sections.ts"
import { createStore } from "../store.ts"
import {
  type NewSessionStart,
  type PageId,
  botGroupFocus,
  newSession,
  page,
  settingsAt,
  temporarySession,
} from "../ui.ts"
import { backToTasks, isNarrow, openPage } from "./layout.ts"

export type NavPlace =
  | { readonly kind: "task"; readonly taskId: string; readonly tabId: string | null }
  | { readonly kind: "page"; readonly id: PageId }
  | { readonly kind: "new"; readonly start: NewSessionStart }
  | { readonly kind: "settings"; readonly section: SettingsSection }

const MAX = 50

export function samePlace(a: NavPlace, b: NavPlace): boolean {
  if (a.kind === "task" && b.kind === "task") return a.taskId === b.taskId
  if (a.kind === "page" && b.kind === "page") return a.id === b.id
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

export function step(state: NavState, dir: -1 | 1, live: (place: NavPlace) => boolean): number {
  for (let i = state.at + dir; i >= 0 && i < state.entries.length; i += dir) {
    const place = state.entries[i]
    if (place && live(place)) return i
  }
  return -1
}

export const navState = createStore<NavState>(emptyNav)

function currentSettings() {
  const at = settingsAt.get()
  if (!at) return null
  if (typeof window !== "undefined" && typeof window.matchMedia === "function" && isNarrow()) return null
  return at
}

function currentPlace(model: AppModel): NavPlace | null {
  const at = currentSettings()
  if (at) return { kind: "settings", section: at.section }
  const id = page.get()
  if (id) return { kind: "page", id }
  const start = newSession.get()
  if (start) return { kind: "new", start }
  const { taskId, tabId } = model.selection.get()
  return taskId ? { kind: "task", taskId, tabId } : null
}

export function isLive(model: AppModel, place: NavPlace): boolean {
  if (place.kind === "new") return !temporarySession(place.start)
  if (place.kind !== "task") return true
  const task = model.tasks.get()?.tasks.find((row) => row.id === place.taskId)
  return task !== undefined && !task.deleting
}

let traversing = false
let tracked: AppModel | null = null

const TAB_PAGES: readonly PageId[] = ["bots", "inbox", "more"]

export function narrowBack(): void {
  const { entries, at } = navState.get()
  const here = entries[at]
  const prev = entries[at - 1]
  const fromTab = prev?.kind === "page" && (prev.id === "inbox" || prev.id === "more")
  if (tracked && fromTab && !(here?.kind === "page" && TAB_PAGES.includes(here.id))) go(tracked, -1)
  else backToTasks()
}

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
    newSession.subscribe(record),
    settingsAt.subscribe(record),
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
  if (place.kind === "settings") {
    if (railFolded.get()) railFolded.set(false)
    settingsAt.set({ section: place.section })
  } else if (place.kind === "task") {
    settingsAt.set(null)
    page.set(null)
    newSession.set(null)
    model.select(place.taskId, place.tabId)
  } else if (place.kind === "page") {
    settingsAt.set(null)
    newSession.set(null)
    openPage(place.id)
  } else {
    settingsAt.set(null)
    page.set(null)
    newSession.set(place.start)
  }
  navState.set({ entries: state.entries, at: to })
  queueMicrotask(() => {
    traversing = false
  })
}

type Origin = { readonly taskId: string; readonly tabId: string | null } | { readonly group: string }

let back: { readonly to: string; readonly origin: Origin } | null = null

export function followLinkTo(model: AppModel, to: string): void {
  const here = model.selection.get()
  const group = page.get() === "bots" ? botGroupFocus.get() : null
  const origin: Origin | null = group ? { group } : here.taskId ? { taskId: here.taskId, tabId: here.tabId } : null
  if (!group && here.taskId === to) return
  if (group) page.set(null)
  model.select(to)
  if (!origin) return
  back = { to, origin }
  const off = model.selection.subscribe(() => {
    if (model.selection.get().taskId === to && page.get() === null) return
    if (back?.to === to) back = null
    off()
  })
}

export function returnFromLink(model: AppModel): boolean {
  if (!back || model.selection.get().taskId !== back.to) return false
  const { origin } = back
  back = null
  if ("group" in origin) openGroup(origin.group)
  else model.select(origin.taskId, origin.tabId)
  return true
}
