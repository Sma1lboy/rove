import type { DesktopTerminalAppearance, DesktopTerminalKeyEvent } from "./desktop-terminal.ts"
import { terminalFontFamily, terminalTheme } from "./prefs-theme.ts"
import { prefsStore } from "./prefs.ts"
import { attachDictationGuard } from "./term-dictation.ts"
import { XTERM_THEME, termFontSize, termLook } from "./term-look.ts"

const MODIFIER_KEYCODE: Readonly<Record<string, number>> = {
  MetaRight: 54,
  MetaLeft: 55,
  ShiftLeft: 56,
  AltLeft: 58,
  ControlLeft: 59,
  ShiftRight: 60,
  AltRight: 61,
  ControlRight: 62,
}

export const isModifierKey = (code: string): boolean => MODIFIER_KEYCODE[code] !== undefined

const NO_KEYCODE = 0xffff

const MAC_KEYCODE: Readonly<Record<string, number>> = {
  KeyA: 0,
  KeyS: 1,
  KeyD: 2,
  KeyF: 3,
  KeyH: 4,
  KeyG: 5,
  KeyZ: 6,
  KeyX: 7,
  KeyC: 8,
  KeyV: 9,
  KeyB: 11,
  KeyQ: 12,
  KeyW: 13,
  KeyE: 14,
  KeyR: 15,
  KeyY: 16,
  KeyT: 17,
  Digit1: 18,
  Digit2: 19,
  Digit3: 20,
  Digit4: 21,
  Digit6: 22,
  Digit5: 23,
  Equal: 24,
  Digit9: 25,
  Digit7: 26,
  Minus: 27,
  Digit8: 28,
  Digit0: 29,
  BracketRight: 30,
  KeyO: 31,
  KeyU: 32,
  BracketLeft: 33,
  KeyI: 34,
  KeyP: 35,
  Enter: 36,
  KeyL: 37,
  KeyJ: 38,
  Quote: 39,
  KeyK: 40,
  Semicolon: 41,
  Backslash: 42,
  Comma: 43,
  Slash: 44,
  KeyN: 45,
  KeyM: 46,
  Period: 47,
  Tab: 48,
  Space: 49,
  Backquote: 50,
  Backspace: 51,
  Escape: 53,
  F5: 96,
  F6: 97,
  F7: 98,
  F3: 99,
  F8: 100,
  F9: 101,
  F11: 103,
  F10: 109,
  F12: 111,
  Home: 115,
  PageUp: 116,
  Delete: 117,
  F4: 118,
  End: 119,
  F2: 120,
  PageDown: 121,
  F1: 122,
  ArrowLeft: 123,
  ArrowRight: 124,
  ArrowDown: 125,
  ArrowUp: 126,
  IntlBackslash: 10,
  NumpadDecimal: 65,
  NumpadMultiply: 67,
  NumpadAdd: 69,
  NumpadDivide: 75,
  NumpadEnter: 76,
  NumpadSubtract: 78,
  NumpadEqual: 81,
  Numpad0: 82,
  Numpad1: 83,
  Numpad2: 84,
  Numpad3: 85,
  Numpad4: 86,
  Numpad5: 87,
  Numpad6: 88,
  Numpad7: 89,
  Numpad8: 91,
  Numpad9: 92,
  ...MODIFIER_KEYCODE,
}

const UNSHIFTED_CODEPOINT: Readonly<Record<string, number>> = {
  Backquote: 96,
  Minus: 45,
  Equal: 61,
  BracketLeft: 91,
  BracketRight: 93,
  Backslash: 92,
  Semicolon: 59,
  Quote: 39,
  Comma: 44,
  Period: 46,
  Slash: 47,
}

export function domMods(e: { shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean }): number {
  return (e.shiftKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.altKey ? 4 : 0) | (e.metaKey ? 8 : 0)
}

export function domMouseButton(button: number): number {
  if (button === 0) return 1
  if (button === 1) return 3
  if (button === 2) return 2
  return button + 1
}

function unshiftedOf(code: string, key: string): number {
  if (code.startsWith("Key") && code.length === 4) return code.charCodeAt(3) + 32
  if (code.startsWith("Digit") && code.length === 6) return code.charCodeAt(5)
  if (UNSHIFTED_CODEPOINT[code] !== undefined) return UNSHIFTED_CODEPOINT[code]!
  if (key.length === 1) return key.codePointAt(0) ?? 0
  return 0
}

export function translateKeyEvent(
  e: {
    readonly code: string
    readonly key: string
    readonly repeat: boolean
    readonly shiftKey: boolean
    readonly ctrlKey: boolean
    readonly altKey: boolean
    readonly metaKey: boolean
    readonly isComposing: boolean
  },
  action: 0 | 1 | 2,
): DesktopTerminalKeyEvent | null {
  const keycode = MAC_KEYCODE[e.code]
  const printable = e.key.length === 1 && !e.ctrlKey && !e.metaKey
  if (keycode === undefined && !printable) return null
  const mods = domMods(e)
  const text = printable ? e.key : undefined
  const consumedMods = text && e.shiftKey ? 1 : 0
  return {
    action: action === 1 && e.repeat ? 2 : action,
    keycode: keycode ?? NO_KEYCODE,
    mods,
    consumedMods,
    ...(text ? { text } : {}),
    unshiftedCodepoint: unshiftedOf(e.code, e.key),
    composing: e.isComposing,
  }
}

export function typedText(text: string): DesktopTerminalKeyEvent {
  return { action: 1, keycode: NO_KEYCODE, mods: 0, consumedMods: 0, text, unshiftedCodepoint: 0, composing: false }
}

export function imeInput(send: { preedit(text: string | null): void; text(text: string): void }) {
  let composing = false
  return {
    composing: () => composing,
    start() {
      composing = true
    },
    update(data: string) {
      send.preedit(data)
    },
    end(data: string) {
      composing = false
      send.preedit(null)
      if (data) send.text(data)
    },
    input(type: string, data: string | null) {
      if (composing || type !== "insertText" || !data) return
      send.text(data.replace(/\r\n|\r|\n/g, "\r"))
    },
  }
}

export function attachGhosttyInput(
  area: HTMLTextAreaElement,
  host: HTMLElement,
  send: { preedit(text: string | null): void; text(text: string): void; bytes(data: string): void },
): { composing(): boolean; typed(): void; dispose(): void } {
  const onText = new Set<(data: string) => void>()
  const onKey = new Set<() => void>()
  const listen = <T>(set: Set<T>, fn: T) => {
    set.add(fn)
    return { dispose: () => void set.delete(fn) }
  }
  const ime = imeInput({
    preedit: send.preedit,
    text(text) {
      send.text(text)
      for (const fn of onText) fn(text)
    },
  })
  const offGuard = attachDictationGuard(
    { textarea: area, element: host, onData: (fn) => listen(onText, fn as (data: string) => void) },
    send.bytes,
    (fn) => listen(onKey, fn),
  )
  const handlers: Record<string, (e: Event) => void> = {
    compositionstart: () => ime.start(),
    compositionupdate: (e) => ime.update((e as CompositionEvent).data),
    compositionend: (e) => ime.end((e as CompositionEvent).data),
    input: (e) => ime.input((e as InputEvent).inputType, (e as InputEvent).data),
  }
  for (const [type, fn] of Object.entries(handlers)) area.addEventListener(type, fn)
  return {
    composing: ime.composing,
    typed() {
      for (const fn of onKey) fn()
    },
    dispose() {
      offGuard()
      for (const [type, fn] of Object.entries(handlers)) area.removeEventListener(type, fn)
    },
  }
}

const ANSI_KEYS = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
  "brightBlack",
  "brightRed",
  "brightGreen",
  "brightYellow",
  "brightBlue",
  "brightMagenta",
  "brightCyan",
  "brightWhite",
] as const

function primaryFontFamily(raw: string | null): string {
  if (!raw) return ""
  const first = raw.split(",")[0]?.trim() ?? ""
  return first.replace(/^["']|["']$/g, "")
}

export function readGhosttyAppearance(): DesktopTerminalAppearance {
  const theme = terminalTheme.get() ?? XTERM_THEME
  const style = getComputedStyle(document.documentElement)
  const palette: string[] = []
  for (const k of ANSI_KEYS) {
    const val = theme[k]
    if (typeof val === "string") palette.push(val)
  }
  return {
    dark: style.colorScheme !== "light",
    foreground: theme.foreground ?? "#e6e4de",
    background: theme.background ?? "#141413",
    fontFamily: primaryFontFamily(terminalFontFamily.get()),
    fontSize: termFontSize(),
    scrollback: prefsStore.get().prefs.scrollbackRows,
    palette,
    cursor: theme.cursor,
    selection: theme.selectionBackground,
    cursorStyle: termLook().cursorStyle,
    cursorBlink: termLook().cursorBlink,
  }
}
