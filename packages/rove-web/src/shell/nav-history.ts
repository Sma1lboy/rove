import type { TaskRow } from "rove-bridge/protocol"
import { openGroup } from "../bots/bot-groups.ts"
import { isBot } from "../bots/bots.ts"
import { t } from "../i18n/index.ts"
import { leaveField } from "../keys/esc-interrupt.ts"
import { workspaceText } from "../keys/keymap-text.ts"
import { everyRow, rowOf } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { type NarrowView, narrowTo, narrowView } from "../panels/panel-layout.ts"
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
  const task = everyRow(model).find((row) => row.id === place.taskId)
  return task !== undefined && !task.deleting
}

let traversing = false
let tracked: AppModel | null = null

const TAB_PAGES: readonly PageId[] = ["bots", "inbox", "more"]

export function fromTab(): "inbox" | "more" | null {
  const { entries, at } = navState.get()
  const here = entries[at]
  const prev = entries[at - 1]
  if (prev?.kind !== "page" || (prev.id !== "inbox" && prev.id !== "more")) return null
  return here?.kind === "page" && TAB_PAGES.includes(here.id) ? null : prev.id
}

function botBehindFiles(): TaskRow | undefined {
  const place = tracked && currentPlace(tracked)
  if (!tracked || place?.kind !== "task" || botGroupFocus.get() || narrowView.get() !== "files") return undefined
  const row = rowOf(tracked, place.taskId)
  return isBot(row) ? row : undefined
}

export function narrowBack(): void {
  if (tracked && returnFromLink(tracked)) return
  const bot = botBehindFiles()
  if (tracked && bot) narrowTo(bot.id, "terminal")
  else if (tracked && fromTab()) go(tracked, -1)
  else backToTasks()
}

export const backsToList = (): boolean => !((tracked && linkOrigin(tracked)) || botBehindFiles() || fromTab())

export function backLabel(): string {
  const origin = tracked && linkOrigin(tracked)
  if (origin) {
    if ("group" in origin) return t("rail.tabs.bots")
    const title = tracked && rowOf(tracked, origin.taskId)?.title
    if (title) return title
  }
  const bot = botBehindFiles()
  if (bot) return bot.label
  const tab = fromTab()
  return tab ? t(`rail.tabs.${tab}`) : workspaceText("narrowBack")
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
    leaveField()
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

type Origin =
  | { readonly taskId: string; readonly tabId: string | null; readonly view?: NarrowView }
  | { readonly group: string }

export const linkBack = createStore<{ readonly to: string; readonly origin: Origin } | null>(null)

export function followLinkTo(model: AppModel, to: string): void {
  const here = model.selection.get()
  const group = page.get() === "bots" ? botGroupFocus.get() : null
  if (!group && here.taskId === to) {
    if (isNarrow()) sameTaskLink(to, here.tabId)
    return
  }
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

function sameTaskLink(taskId: string, tabId: string | null): void {
  if (narrowView.get() === "browser") return
  const link = { to: taskId, origin: { taskId, tabId, view: narrowView.get() } }
  linkBack.set(link)
  const off = narrowView.subscribe(() => {
    if (narrowView.get() === "browser") return
    if (linkBack.get() === link) linkBack.set(null)
    off()
  })
}

function linkOrigin(model: AppModel): Origin | null {
  const link = linkBack.get()
  return link && page.get() === null && model.selection.get().taskId === link.to ? link.origin : null
}

export function returnFromLink(model: AppModel): boolean {
  const origin = linkOrigin(model)
  if (!origin) return false
  linkBack.set(null)
  if ("group" in origin) openGroup(origin.group)
  else if (origin.view) narrowTo(origin.taskId, origin.view)
  else model.select(origin.taskId, origin.tabId)
  return true
}
