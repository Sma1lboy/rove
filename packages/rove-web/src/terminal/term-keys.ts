export type TermKey = { readonly id: string; readonly cap: string; readonly bytes: (appCursor: boolean) => string }

const arrow = (id: string, cap: string, final: string): TermKey => ({
  id,
  cap,
  bytes: (appCursor) => `\x1b${appCursor ? "O" : "["}${final}`,
})

const ENTER: TermKey = { id: "enter", cap: "⏎", bytes: () => "\r" }

export const TERM_KEYS: readonly TermKey[] = [
  { id: "esc", cap: "esc", bytes: () => "\x1b" },
  { id: "tab", cap: "tab", bytes: () => "\t" },
  { id: "backtab", cap: "⇧tab", bytes: () => "\x1b[Z" },
  { id: "interrupt", cap: "^C", bytes: () => "\x03" },
  arrow("up", "↑", "A"),
  arrow("down", "↓", "B"),
  arrow("left", "←", "D"),
  arrow("right", "→", "C"),
  ENTER,
]

const FIRST = ["esc", "backtab", "interrupt", "up", "down", "enter"]

export function keyPages(atMenu: boolean): { readonly first: readonly TermKey[]; readonly rest: readonly TermKey[] } {
  const first = atMenu
    ? [...MENU_KEYS.slice(0, -1), TERM_KEYS[0], ENTER]
    : TERM_KEYS.filter((key) => FIRST.includes(key.id))
  return { first, rest: TERM_KEYS.filter((key) => !first.includes(key)) }
}

const digit = (n: number): TermKey => ({ id: `option-${n}`, cap: String(n), bytes: () => String(n) })

export const MENU_KEYS: readonly TermKey[] = [digit(1), digit(2), digit(3), digit(4), ENTER]

export function ctrlChord(data: string): string {
  if (data.length !== 1) return data
  const code = data.toUpperCase().charCodeAt(0)
  if (code === 0x20) return "\x00"
  if (code === 0x3f) return "\x7f"
  return code >= 0x40 && code <= 0x5f ? String.fromCharCode(code & 0x1f) : data
}

export const SHIFT_ENTER = "\x1b[27;2;13~"

type EnterPress = Pick<KeyboardEvent, "key" | "shiftKey" | "ctrlKey" | "metaKey" | "altKey" | "isComposing" | "keyCode">

export function isShiftEnter(e: EnterPress): boolean {
  if (e.key !== "Enter" || !e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return false
  return !e.isComposing && e.keyCode !== 229
}

export function isCopyChord(e: KeyboardEvent): "interrupt-or-copy" | "copy" | null {
  if (e.type !== "keydown" || e.key.toLowerCase() !== "c" || e.altKey) return null
  if (e.metaKey || (e.ctrlKey && e.shiftKey)) return "copy"
  return e.ctrlKey ? "interrupt-or-copy" : null
}

export type BrowserReservedKeyEvent = Pick<
  KeyboardEvent,
  "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"
>

export function macDeleteKey(
  e: BrowserReservedKeyEvent,
  isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform),
): { readonly code: string; readonly key: string } | null {
  if (!isMac || e.altKey || e.shiftKey || e.metaKey === e.ctrlKey) return null
  if (e.key !== "Backspace" && e.code !== "Backspace") return null
  return e.metaKey ? { code: "KeyU", key: "u" } : { code: "KeyW", key: "w" }
}

const MODIFIER_KEYS = new Set(["Meta", "Control", "Shift", "Alt", "AltGraph"])
const CTRL_SHIFT_BROWSER_LETTERS = new Set(["R", "I", "J", "T", "N", "W", "Q", "V"])

function letterOf(e: BrowserReservedKeyEvent): string {
  if (/^Key[A-Z]$/.test(e.code)) return e.code[3]!
  return e.key.length === 1 ? e.key.toUpperCase() : ""
}

export function isBrowserReservedKey(
  e: BrowserReservedKeyEvent,
  isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform),
): boolean {
  if (MODIFIER_KEYS.has(e.key) || /^(Meta|Control|Shift|Alt)(Left|Right)$/.test(e.code)) return false
  if (e.metaKey) return true
  if ((e.key === "F5" || e.code === "F5") && !e.altKey) return true
  if (
    !e.ctrlKey &&
    !e.altKey &&
    !e.shiftKey &&
    (e.key === "F11" || e.code === "F11" || e.key === "F12" || e.code === "F12")
  ) {
    return true
  }
  if (!e.ctrlKey || e.altKey) return false
  if (e.key === "Tab" || e.code === "Tab") return true
  if (e.shiftKey) {
    return CTRL_SHIFT_BROWSER_LETTERS.has(letterOf(e)) || e.key === "+" || e.code === "Equal" || e.code === "NumpadAdd"
  }
  if (isMac) return false
  return (
    e.key === "+" ||
    e.key === "=" ||
    e.key === "-" ||
    e.key === "0" ||
    e.code === "Equal" ||
    e.code === "Minus" ||
    e.code === "Digit0" ||
    e.code === "NumpadAdd" ||
    e.code === "NumpadSubtract" ||
    e.code === "Numpad0"
  )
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

export function unshiftedOf(code: string, key: string): number {
  if (code.startsWith("Key") && code.length === 4) return code.charCodeAt(3) + 32
  if (code.startsWith("Digit") && code.length === 6) return code.charCodeAt(5)
  if (UNSHIFTED_CODEPOINT[code] !== undefined) return UNSHIFTED_CODEPOINT[code]!
  if (key.length === 1) return key.codePointAt(0) ?? 0
  return 0
}
