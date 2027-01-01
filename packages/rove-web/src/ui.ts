import { isUngrouped } from "@sma1lboy/rove-core/types/task-scratch.ts"
import type { MenuState, MenuItem as UiMenuItem } from "@sma1lboy/rove-ui/menu-items.ts"
import type { MouseEvent, ReactNode } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import type { FileJump } from "./browser/file-jump.ts"
import { type SkyScene, nextSky } from "./celestial/visits.ts"
import type { DiffScope } from "./panels/panel-model.ts"
import { SECTION_GROUPS, type SettingsSection } from "./settings/settings-sections.ts"
import { beforeLayer, layerDepth, takePrePushed, watchOverlayStore } from "./shell/back/layers.ts"
import { createStore } from "./store.ts"
import { getDraft, setDraft } from "./terminal/composer/term-drafts.ts"

export type { MenuKeyHit, MenuState } from "@sma1lboy/rove-ui/menu-items.ts"
export { menuKeyHit } from "@sma1lboy/rove-ui/menu-items.ts"

export interface MenuItem extends UiMenuItem {
  readonly binding?: string
  readonly children?: readonly MenuItem[]
  readonly rare?: boolean
  readonly phoneTop?: boolean
}

export function tuckRare(items: readonly MenuItem[], label: string): MenuItem[] {
  const rare = items.filter((item) => item.rare)
  if (rare.length === 0) return [...items]
  const rest = items.filter((item) => !rare.includes(item))
  const tucked = ({ section: _, children, ...item }: MenuItem): MenuItem =>
    children
      ? { ...item, label: `${item.label}…`, run: () => lastMenu && menu.set({ ...lastMenu, items: children }) }
      : item
  const more: MenuItem = { label, section: "more", children: rare.map(tucked) }
  const at = rest.findIndex((item) => item.section === "danger")
  return at < 0 ? [...rest, more] : [...rest.slice(0, at), more, ...rest.slice(at)]
}

export function phoneRowMenu(items: readonly MenuItem[], label: string): MenuItem[] {
  const top = items.filter((item) => item.phoneTop)
  const rest = items.filter((item) => !item.phoneTop)
  const rename = rest.filter((item) => item.binding === "sidebar.rename")
  const sections = [...new Set(rest.map((item) => item.section))]
  const more = [
    ...rename,
    ...sections.flatMap((section) => {
      const own = rest.filter((item) => item.section === section && !rename.includes(item))
      return [...own.filter((item) => !item.rare), ...own.filter((item) => item.rare)]
    }),
  ]
  const strip = ({ section: _, ...item }: MenuItem): MenuItem => item
  return [...top.map(strip), ...(more.length ? [{ label, children: more }] : [])]
}

export function findBinding(items: readonly MenuItem[], binding: string): MenuItem | undefined {
  for (const item of items) {
    if (item.binding === binding) return item
    const inner = item.children && findBinding(item.children, binding)
    if (inner) return inner
  }
  return undefined
}

export type ToastTone = "info" | "success" | "warning" | "error" | "question"

export interface Toast {
  readonly id: number
  readonly text: string
  readonly tone: ToastTone
  readonly action?: ToastAction
  readonly about?: string
  readonly ms?: number
  readonly leaving?: boolean
}

export interface ToastAction {
  readonly of?: string
  readonly outlivesTask?: true
  readonly label: string
  readonly run: () => void
  readonly taskId?: string
  readonly tabId?: string
  readonly notice?: { readonly name: string; readonly state: string; readonly ask?: string }
}

export const menu = watchOverlayStore(createStore<MenuState | null>(null))
let lastMenu: MenuState | null = null
menu.subscribe(() => {
  lastMenu = menu.get() ?? lastMenu
})

export function openMenu(e: MouseEvent, items: readonly MenuItem[]): void {
  e.preventDefault()
  const target = e.currentTarget as Element
  const fromKeyboard = e.button !== 2
  if (e.type === "contextmenu" && (e.clientX || e.clientY)) {
    menu.set({ x: e.clientX, y: e.clientY, items, target, fromKeyboard })
    return
  }
  const box = target.getBoundingClientRect()
  const atRight = box.left + box.width / 2 > window.innerWidth / 2
  menu.set({ x: box.left, y: box.bottom + 2, ...(atRight ? { right: box.right } : {}), items, target, fromKeyboard })
}

export function menuUnder(button: Element, items: readonly MenuItem[]): void {
  const { left, bottom } = button.getBoundingClientRect()
  menu.set({ x: left, y: bottom + 2, items, target: button, fromKeyboard: true })
}

export const dialog = watchOverlayStore(createStore<ReactNode | null>(null))

let dialogOrigin: HTMLElement | null = null
dialog.subscribe(() => {
  const active = document.activeElement
  if (dialog.get() !== null) {
    if (!dialogOrigin && active instanceof HTMLElement && !active.closest(".dialog")) dialogOrigin = active
    return
  }
  const origin = dialogOrigin
  dialogOrigin = null
  window.setTimeout(() => {
    if (origin?.isConnected && (!document.activeElement || document.activeElement === document.body)) origin.focus()
  }, 0)
})
export const toasts = createStore<readonly Toast[]>([])

export interface Preview {
  readonly taskId: string
  readonly path: string
  readonly scope: DiffScope
  readonly file?: true
  readonly borrowed?: true
  readonly jump?: FileJump
}

export const PAGE_IDS = [
  "bots",
  "worktrees",
  "update",
  "kanban",
  "routines",
  "issues",
  "mods",
  "connectors",
  "compare",
  "usage",
  "sessions",
  "inbox",
  "more",
  "space",
] as const
export type PageId = (typeof PAGE_IDS)[number]

function keptAcrossReload<T>(key: string, valid: (raw: unknown) => T | null) {
  let initial: T | null = null
  try {
    initial = valid(JSON.parse(sessionStorage.getItem(key) ?? "null"))
  } catch {}
  const store = createStore<T | null>(initial)
  store.subscribe(() => {
    try {
      const now = store.get()
      if (now === null) sessionStorage.removeItem(key)
      else sessionStorage.setItem(key, JSON.stringify(now))
    } catch {}
  })
  return store
}

export const SELECTION_KEY = "rove.web.selection"
export const pageId = (raw: unknown): PageId | null => PAGE_IDS.find((id) => id === raw) ?? null
export const page = keptAcrossReload<PageId>("rove.web.page", pageId)
export const inboxBot = keptAcrossReload<string>("rove.web.inboxBot", (raw) => (typeof raw === "string" ? raw : null))
export interface SettingsAt {
  readonly section: SettingsSection
  readonly focus?: string
}
const SETTINGS_SECTIONS: readonly string[] = SECTION_GROUPS.flatMap((group) => [...group.sections])
export function settingsSection(raw: unknown): SettingsSection | null {
  return typeof raw === "string" && SETTINGS_SECTIONS.includes(raw) ? (raw as SettingsSection) : null
}
export const settingsAt = keptAcrossReload<SettingsAt>("rove.web.settings", (raw) => {
  const section = settingsSection(raw && typeof raw === "object" ? (raw as { section?: unknown }).section : null)
  return section && { section }
})
export const launchFocus = keptAcrossReload<string>("rove.web.launch", (raw) => (typeof raw === "string" ? raw : null))
export const routineFocus = createStore<string | null>(null)
export const connectorFocus = createStore<string | null>(null)
export const kanbanFocus = createStore<{ readonly repo: string; readonly issue: number } | null>(null)
export const groupAt = createStore<{ readonly group: string; readonly from?: string; readonly item?: string } | null>(
  null,
)
export const modFocus = keptAcrossReload<string>("rove.web.modFocus", (raw) => (typeof raw === "string" ? raw : null))
export const spaceFocus = keptAcrossReload<string>("rove.web.space", (raw) => (typeof raw === "string" ? raw : null))
export const spaceSession = keptAcrossReload<string>("rove.web.spaceSession", (raw) =>
  typeof raw === "string" ? raw : null,
)
export const compareGroup = keptAcrossReload<string>("rove.web.compareGroup", (raw) =>
  typeof raw === "string" ? raw : null,
)
export const botGroupFocus = keptAcrossReload<string>("rove.web.botGroup", (raw) =>
  typeof raw === "string" ? raw : null,
)
export const botGroupFrom = keptAcrossReload<"rail" | "list">("rove.web.botGroupFrom", (raw) =>
  raw === "list" ? "list" : "rail",
)
export const sessionsRepo = keptAcrossReload<string>("rove.web.sessionsRepo", (raw) =>
  typeof raw === "string" ? raw : null,
)
export const sessionsTab = createStore<"active" | "archived">("active")
export const sessionsSearch = createStore(false)
export const sessionsQuery = createStore("")
export const activeStream = createStore<string | null>(null)
export interface HandoffSource {
  readonly taskId: string
  readonly tabId: string
}

export interface NewSessionStart {
  readonly handoff?: HandoffSource
  readonly forkOf?: string
  readonly runAgain?: string
  readonly loadingRetry?: string
  readonly sky?: SkyScene
  readonly repo?: string
  readonly baseBranch?: string
  readonly machine?: string
  readonly engineThere?: true
  readonly prompt?: string
  readonly ungrouped?: true
  readonly engine?: string
  readonly pins?: { readonly model?: string; readonly effort?: string }
  readonly worktree?: boolean
  readonly extras?: readonly { readonly repo: string; readonly baseRef?: string }[]
  readonly retryOf?: { readonly id: string; readonly label: string }
}

export function sourceId(seed: NewSessionStart) {
  return seed.handoff?.taskId ?? seed.forkOf ?? seed.runAgain ?? seed.retryOf?.id
}

export function temporarySession(start: NewSessionStart | null) {
  return !!(start && (start.loadingRetry || sourceId(start)))
}

const ACTIONS_KEY = "rove.web.actions"

function loadActions(): readonly NewSessionStart[] {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(ACTIONS_KEY) ?? "[]")
    return Array.isArray(raw) ? raw.filter((seed) => seed && typeof seed === "object" && sourceId(seed)) : []
  } catch {
    return []
  }
}

export const actionDrafts = createStore<readonly NewSessionStart[]>(loadActions())
actionDrafts.subscribe(() => {
  try {
    sessionStorage.setItem(ACTIONS_KEY, JSON.stringify(actionDrafts.get()))
  } catch {}
})

export function actionKey(seed: NewSessionStart) {
  return JSON.stringify([seed.handoff?.taskId, seed.handoff?.tabId, seed.forkOf, seed.runAgain, seed.retryOf?.id])
}

export const actionDraftKey = (seed: NewSessionStart): string => `form/action/${actionKey(seed)}`

export function finishAction(seed: NewSessionStart) {
  const active = newSession.get() === seed
  if (active) newSession.set(null)
  const all = actionDrafts.get()
  if (all.includes(seed)) actionDrafts.set(all.filter((s) => s !== seed))
  setDraft(actionDraftKey(seed), "")
  return active
}

export function discardAction() {
  const seed = newSession.get()
  if (seed) finishAction(seed)
}

export function leaveAction() {
  const seed = newSession.get()
  if (seed && getDraft(actionDraftKey(seed)) !== "") newSession.set(null)
  else discardAction()
}

export function dismissSessionAction() {
  if (temporarySession(newSession.get())) newSession.set(null)
}

const NEW_SESSION_KEY = "rove.web.newSession"

function loadNewSession(): NewSessionStart | null {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(NEW_SESSION_KEY) ?? "null")
    return raw && typeof raw === "object" && !temporarySession(raw as NewSessionStart) ? (raw as NewSessionStart) : null
  } catch {
    return null
  }
}

export const newSession = createStore<NewSessionStart | null>(loadNewSession())
newSession.subscribe(() => {
  try {
    const start = newSession.get()
    if (!start || temporarySession(start)) return sessionStorage.removeItem(NEW_SESSION_KEY)
    const { prompt: _prompt, ...kept } = start
    sessionStorage.setItem(NEW_SESSION_KEY, JSON.stringify(kept))
  } catch {}
})

page.subscribe(() => {
  if (page.get()) dismissSessionAction()
})
settingsAt.subscribe(() => {
  if (settingsAt.get()) dismissSessionAction()
})

export function openNewSession(
  repo?: string,
  baseBranch?: string,
  machine?: string,
  prompt?: string,
  ungrouped?: boolean,
): void {
  openNewSessionFrom({
    ...(repo ? { repo } : {}),
    ...(baseBranch ? { baseBranch } : {}),
    ...(machine ? { machine } : {}),
    ...(prompt ? { prompt } : {}),
    ...(ungrouped ? { ungrouped: true as const } : {}),
  })
}

export function openNewSessionFor(task: TaskRow | null | undefined): void {
  if (task && !isUngrouped(task) && task.connector !== "bot") openNewSession(task.repo, undefined, task.machine?.id)
  else openNewSession(undefined, undefined, undefined, undefined, true)
}

export function startNewTask(repo?: string, machine?: string): void {
  repo || machine ? openNewSession(repo, undefined, machine) : startNewUngrouped()
}

export function startNewUngrouped(): void {
  openNewSession(undefined, undefined, undefined, undefined, true)
}

export function openNewSessionFrom(seed: NewSessionStart): void {
  if (!takePrePushed()) {
    const depth = layerDepth()
    if (depth === 0 || (depth === 1 && (page.get() === "inbox" || page.get() === "more"))) beforeLayer()
  }
  settingsAt.set(null)
  page.set(null)
  launchFocus.set(null)
  dialog.set(null)
  if (sourceId(seed)) {
    const drafts = actionDrafts.get()
    const existing = drafts.find((item) => actionKey(item) === actionKey(seed))
    if (existing) {
      const again = seed.engine ? { ...existing, engine: seed.engine, pins: seed.pins } : existing
      actionDrafts.set([again, ...drafts.filter((item) => item !== existing)])
      newSession.set(again)
      return
    }
    const next = { ...seed, sky: nextSky() }
    actionDrafts.set([next, ...drafts])
    newSession.set(next)
  } else newSession.set({ ...seed, sky: nextSky() })
}

export function openNewSessionFromLink(): void {
  const params = new URLSearchParams(window.location.search)
  const prompt = params.get("prompt")
  if (prompt === null) return
  const repo = params.get("repo") ?? undefined
  params.delete("prompt")
  params.delete("repo")
  const rest = params.toString()
  history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`)
  openNewSession(repo, undefined, undefined, prompt)
}

let nextToast = 1
const TOAST_MS = 4000
const ACTION_TOAST_MS = 8000

export interface ToastDriver {
  readonly push: (item: Toast, duration: number, onGone: (id: number) => void) => void
  readonly dismiss: (id: number) => void
}

const durationOf = (item: Toast): number => item.ms ?? (item.action ? ACTION_TOAST_MS : TOAST_MS)
let toastDriver: ToastDriver | null = null

export function setToastDriver(next: ToastDriver | null): void {
  toastDriver = next
  if (!next) return
  for (const item of toasts.get()) next.push(item, durationOf(item), removeToastRecord)
}

function removeToastRecord(id: number): void {
  if (!toasts.get().some((t) => t.id === id)) return
  toasts.set(toasts.get().filter((t) => t.id !== id))
}

export function toast(text: string, tone: ToastTone = "info", action?: ToastAction, ms?: number, about?: string): void {
  const duplicate = toasts
    .get()
    .some(
      (item) =>
        !item.leaving &&
        item.text === text &&
        item.tone === tone &&
        item.about === about &&
        item.action?.taskId === action?.taskId &&
        item.action?.tabId === action?.tabId &&
        item.action?.of === action?.of,
    )
  if (duplicate) return
  const id = nextToast++
  const item: Toast = { id, text, tone, action, about, ms }
  toasts.set([...toasts.get(), item])
  toastDriver?.push(item, durationOf(item), removeToastRecord)
}

export const LEAVE_MS = 140

export function reducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
}

export function dismissToast(id: number): void {
  if (!toasts.get().some((t) => t.id === id)) return
  removeToastRecord(id)
  toastDriver?.dismiss(id)
}

export function dismissToastsAbout(about: string): void {
  for (const item of toasts.get()) if (item.about === about) dismissToast(item.id)
}

export function swapToast(about: string, text: string, tone: ToastTone = "info"): void {
  const list = toasts.get()
  let at = -1
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i]?.about === about && !list[i]?.leaving) {
      at = i
      break
    }
  }
  if (at < 0) {
    toast(text, tone, undefined, undefined, about)
    return
  }
  const item: Toast = { ...list[at], text, tone }
  toasts.set([...list.slice(0, at), item, ...list.slice(at + 1)])
  toastDriver?.push(item, TOAST_MS, removeToastRecord)
}

export function dismissWaiting(about: string, label: string): void {
  for (const item of toasts.get()) {
    if (item.about === about && item.text === label && !item.leaving) dismissToast(item.id)
  }
}

export function dismissTaskToasts(taskId: string, tabId?: string | null, noticesOnly = false): void {
  for (const item of toasts.get()) {
    const action = item.action
    if (noticesOnly && !action?.notice) continue
    if (action?.taskId === taskId && (tabId === undefined || !action.tabId || action.tabId === tabId))
      dismissToast(item.id)
  }
}

export function dismissGoneTaskToasts(here: ReadonlySet<string> | ReadonlyMap<string, unknown>): void {
  for (const { action } of toasts.get())
    if (action?.taskId && !action.outlivesTask && !here.has(action.taskId)) dismissTaskToasts(action.taskId)
}

export function closeDialog(): void {
  dialog.set(null)
}

export function closeDialogWithoutRestore(): void {
  dialogOrigin = null
  dialog.set(null)
}

export const layoutMoving = createStore<"slide" | "drag" | null>(null)
let slideTimer: number | null = null

export function slideLayout(): void {
  if (layoutMoving.get() === "drag") return
  if (slideTimer !== null) window.clearTimeout(slideTimer)
  layoutMoving.set("slide")
  slideTimer = window.setTimeout(() => layoutMoving.set(null), 240)
}

export function dragLayout(on: boolean): void {
  if (slideTimer !== null) window.clearTimeout(slideTimer)
  slideTimer = null
  layoutMoving.set(on ? "drag" : null)
}
