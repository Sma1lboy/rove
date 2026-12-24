import { createStore } from "../store.ts"

const HERE = "rove.web.phoneChat"
const LAST_GROUP = "rove.web.lastGroup"
const PLACE = "rove.web.phonePlace"
const OPENINGS = "rove.web.phoneOpenings"
const MOST_CRASHES = 2
const STEADY_MS = 10_000

export type ChatPlace = { readonly group: string } | { readonly task: string }

function read(box: () => Storage, key: string): string | null {
  try {
    return box().getItem(key)
  } catch {
    return null
  }
}

function write(box: () => Storage, key: string, value: string | null): void {
  try {
    if (value === null) box().removeItem(key)
    else box().setItem(key, value)
  } catch {}
}

export function chatLeftOpen(): ChatPlace | null {
  const raw = read(() => sessionStorage, HERE) ?? ""
  if (raw.startsWith("group:")) return { group: raw.slice(6) }
  const task = /^(?:task|bot):(.+)$/.exec(raw)?.[1]
  return task ? { task } : null
}

export function noteChatOpen(place: ChatPlace | null): void {
  write(
    () => sessionStorage,
    HERE,
    place === null ? null : "group" in place ? `group:${place.group}` : `task:${place.task}`,
  )
}

export interface SessionPlace {
  readonly taskId: string
  readonly tabId: string | null
  readonly view: string
  readonly panel: unknown
}

export function placeLeft(): SessionPlace | null {
  try {
    const place = JSON.parse(read(() => sessionStorage, PLACE) ?? "null") as SessionPlace | null
    return typeof place?.taskId === "string" && typeof place.view === "string" ? place : null
  } catch {
    return null
  }
}

export const notePlace = (place: SessionPlace): void => write(() => sessionStorage, PLACE, JSON.stringify(place))

let crashed = false
export const noteCrash = (): void => {
  crashed = true
}

export function opensAgain(): boolean {
  const openings = Number(read(() => sessionStorage, OPENINGS)) || 0
  const again = openings < MOST_CRASHES
  write(() => sessionStorage, OPENINGS, again ? String(openings + 1) : null)
  return again
}

export function forgetOnceSteady(): void {
  const steady = () => {
    if (!crashed) write(() => sessionStorage, OPENINGS, null)
  }
  setTimeout(steady, STEADY_MS)
  window.addEventListener("pagehide", steady)
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") steady()
  })
}

export const lastGroup = createStore<string | null>(read(() => localStorage, LAST_GROUP))
lastGroup.subscribe(() => write(() => localStorage, LAST_GROUP, lastGroup.get()))

export interface PhoneScreen {
  readonly pane: "sidebar" | "workspace"
  readonly page: string | null
  readonly group: string | null
  readonly composing: boolean
  readonly task: string | null
  readonly listed: boolean
}

export function chatOnScreen(at: PhoneScreen): ChatPlace | "unknown" | null {
  if (at.pane === "sidebar") return null
  if (at.page === "bots" && at.group) return { group: at.group }
  if (at.page !== null || at.composing) return null
  if (at.task) return { task: at.task }
  return at.listed ? null : "unknown"
}

export function resumesChat(
  left: ChatPlace | null,
  now: { readonly page: string | null; readonly group: string | null; readonly taskId: string | null },
): boolean {
  if (!left) return false
  if ("group" in left) return now.page === "bots" && now.group === left.group
  return now.page === null && now.taskId === left.task
}
