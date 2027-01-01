import type { KeyboardEvent as ReactKeyboardEvent } from "react"
import { createStore } from "../store.ts"
import { settingsAt } from "../ui.ts"

export interface SettingsSearchState {
  readonly query: string
  readonly selected: number
}

const EMPTY: SettingsSearchState = { query: "", selected: 0 }

export const settingsSearch = createStore<SettingsSearchState>(EMPTY)
export const settingsDeep = createStore<{ readonly title: string; readonly back: () => void } | null>(null)

export function setSettingsQuery(query: string): void {
  settingsSearch.set({ query, selected: 0 })
}

export function setSettingsSelected(selected: number): void {
  const now = settingsSearch.get()
  if (now.selected === selected) return
  settingsSearch.set({ ...now, selected })
}

export function clearSettingsSearch(): void {
  const now = settingsSearch.get()
  if (now.query === "" && now.selected === 0) return
  settingsSearch.set(EMPTY)
}

export type SettingsSearchNavKey = "ArrowDown" | "ArrowUp" | "Enter"

let navHandler: ((key: SettingsSearchNavKey) => boolean) | null = null

export function registerSettingsSearchKeys(handler: ((key: SettingsSearchNavKey) => boolean) | null): void {
  navHandler = handler
}

export function runSettingsSearchKey(key: SettingsSearchNavKey): boolean {
  return navHandler ? navHandler(key) : false
}

export function focusSettingsSearch(): void {
  document.querySelector<HTMLInputElement>("[data-settings-search]")?.focus()
}

export function blurSettingsField(e: ReactKeyboardEvent<HTMLElement>): void {
  if (e.nativeEvent.isComposing || e.keyCode === 229) return
  const field = e.target
  if (e.key === "Escape" && (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) {
    field.blur()
    e.preventDefault()
    e.stopPropagation()
    e.nativeEvent.stopImmediatePropagation()
  }
}

settingsAt.subscribe(() => {
  if (settingsAt.get() === null) clearSettingsSearch()
})
