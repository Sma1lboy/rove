import { MAC_DESKTOP } from "../../browser/desktop-browser.ts"
import { createStore, useStore } from "../../store.ts"

export interface DesktopTerminalAppearance {
  readonly dark: boolean
  readonly foreground: string
  readonly background: string
  readonly fontFamily?: string
  readonly fontSize: number
  readonly scrollback: number
  readonly palette?: readonly string[]
  readonly cursor?: string
  readonly selection?: string
  readonly cursorStyle?: "block" | "bar" | "underline"
  readonly cursorBlink?: boolean
}

export interface DesktopTerminalKeyEvent {
  readonly action: 0 | 1 | 2
  readonly keycode: number
  readonly mods: number
  readonly consumedMods: number
  readonly text?: string
  readonly unshiftedCodepoint: number
  readonly composing: boolean
}

export interface DesktopTerminalEvent {
  readonly id: string
  readonly action:
    | "size"
    | "scrollbar"
    | "selection"
    | "cursor"
    | "title"
    | "bell"
    | "notice"
    | "exit"
    | "clipboardWrite"
  readonly cols?: number
  readonly rows?: number
  readonly total?: number
  readonly offset?: number
  readonly len?: number
  readonly selected?: boolean
  readonly cursor?: string
  readonly title?: string
  readonly text?: string
  readonly code?: number | null
  readonly notice?:
    | { readonly kind: "none" }
    | { readonly kind: "notLive" }
    | { readonly kind: "restored" }
    | { readonly kind: "exited"; readonly code: number | null }
    | { readonly kind: "failed"; readonly message: string }
}

export interface DesktopTerminalBridge {
  readonly available: boolean
  readonly forceEnabled: boolean
  create(opts: {
    readonly id: string
    readonly taskId: string
    readonly tabId: string
    readonly leafId?: string
    readonly width: number
    readonly height: number
    readonly scale: number
    readonly appearance: DesktopTerminalAppearance
    readonly focus?: boolean
  }): Promise<boolean>
  resize(id: string, width: number, height: number, scale: number): Promise<void>
  setAppearance(id: string, appearance: DesktopTerminalAppearance): Promise<void>
  setFocus(id: string, focused: boolean): void
  setVisible(id: string, visible: boolean): void
  sendKey(id: string, ev: DesktopTerminalKeyEvent): void
  sendText(id: string, text: string): void
  sendPreedit(id: string, text: string | null): void
  sendPaste(id: string, text: string): void
  mousePos(id: string, x: number, y: number, mods: number): void
  mouseButton(id: string, pressed: boolean, button: number, mods: number): void
  mouseScroll(id: string, dx: number, dy: number, precision: boolean, momentum?: number): void
  performAction(id: string, name: string): Promise<boolean>
  input(id: string, data: string): void
  reattach(id: string): Promise<void>
  getSelection(id: string): Promise<string>
  getImePoint(id: string): Promise<{ x: number; y: number; width: number; height: number }>
  destroy(id: string): Promise<void>
  onEvent(listener: (event: DesktopTerminalEvent) => void): () => void
  onFrame(id: string, listener: () => void): () => void
  benchViewport?(id: string): Promise<string>
}

const STORAGE_KEY = "rove.desktop.nativeGhostty"

function readStoredPref(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(STORAGE_KEY) === "1"
  } catch {
    return false
  }
}

export const nativeGhosttyPref = createStore<boolean>(readStoredPref())

export function setNativeGhosttyPref(enabled: boolean): void {
  try {
    if (typeof localStorage !== "undefined") {
      if (enabled) localStorage.setItem(STORAGE_KEY, "1")
      else localStorage.removeItem(STORAGE_KEY)
    }
  } catch {}
  nativeGhosttyPref.set(enabled)
}

export function desktopTerminal(): DesktopTerminalBridge | null {
  if (typeof window === "undefined") return null
  const term = window.roveDesktop?.terminal
  return MAC_DESKTOP && term?.available ? term : null
}

export function hasDesktopTerminal(): boolean {
  return desktopTerminal() !== null
}

export function useNativeGhosttyEnabled(): boolean {
  const pref = useStore(nativeGhosttyPref)
  const term = desktopTerminal()
  if (!term) return false
  return term.forceEnabled || pref
}
