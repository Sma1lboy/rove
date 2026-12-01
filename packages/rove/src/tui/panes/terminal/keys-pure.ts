import type { KeyEvent } from "@opentui/core"

import { defaultChordsOf } from "@sma1lboy/rove-client/keys/keybindings.ts"
import { isKittyModifierKeyEvent } from "@sma1lboy/rove-client/keys/modifier-keys.ts"

// biome-ignore lint/suspicious/noControlCharactersInRegex: matching the raw ESC-prefixed kitty wire encoding is the whole point
const KITTY_CSI_U_RE = /^\x1b\[[\d:;]*u$/

function containsControlCharacter(value: string): boolean {
  for (const character of value) {
    const codePoint = character.codePointAt(0)
    if (codePoint === undefined || codePoint <= 0x1f || (codePoint >= 0x7f && codePoint <= 0x9f)) return true
  }
  return false
}

const CTRL_PUNCT_C0: Record<string, string> = {
  "@": "\x00",
  "[": "\x1b",
  "\\": "\x1c",
  "]": "\x1d",
  "^": "\x1e",
  _: "\x1f",
  "?": "\x7f",
}

type LegacyFunctionKey =
  | { readonly kind: "ss3"; readonly final: string }
  | { readonly kind: "tilde"; readonly number: number }

const LEGACY_FUNCTION_KEYS: Readonly<Record<string, LegacyFunctionKey>> = {
  f1: { kind: "ss3", final: "P" },
  f2: { kind: "ss3", final: "Q" },
  f3: { kind: "ss3", final: "R" },
  f4: { kind: "ss3", final: "S" },
  f5: { kind: "tilde", number: 15 },
  f6: { kind: "tilde", number: 17 },
  f7: { kind: "tilde", number: 18 },
  f8: { kind: "tilde", number: 19 },
  f9: { kind: "tilde", number: 20 },
  f10: { kind: "tilde", number: 21 },
  f11: { kind: "tilde", number: 23 },
  f12: { kind: "tilde", number: 24 },
}

const XTERM_MODIFIER_NAMED_KEYS = new Set([
  "delete",
  "kpdelete",
  "insert",
  "kpinsert",
  "up",
  "kpup",
  "down",
  "kpdown",
  "right",
  "kpright",
  "left",
  "kpleft",
  "home",
  "kphome",
  "end",
  "kpend",
  "pageup",
  "kppageup",
  "pagedown",
  "kppagedown",
])

function legacyModifier(evt: KeyEvent): number {
  return (
    1 +
    (evt.shift ? 1 : 0) +
    (evt.option || evt.meta ? 2 : 0) +
    (evt.ctrl ? 4 : 0) +
    (evt.super ? 8 : 0) +
    (evt.hyper ? 16 : 0)
  )
}

function legacyCursorSequence(evt: KeyEvent, final: string, applicationCursorKeys: boolean): string {
  const modifier = legacyModifier(evt)
  if (modifier !== 1) return `\x1b[1;${modifier}${final}`
  return applicationCursorKeys ? `\x1bO${final}` : `\x1b[${final}`
}

function legacyTildeSequence(evt: KeyEvent, number: number): string {
  const modifier = legacyModifier(evt)
  return modifier === 1 ? `\x1b[${number}~` : `\x1b[${number};${modifier}~`
}

function legacyFunctionSequence(evt: KeyEvent, key: LegacyFunctionKey): string {
  if (key.kind === "tilde") return legacyTildeSequence(evt, key.number)
  const modifier = legacyModifier(evt)
  return modifier === 1 ? `\x1bO${key.final}` : `\x1b[1;${modifier}${key.final}`
}

export interface TerminalInputModes {
  readonly applicationCursorKeys: boolean
  readonly applicationKeypad: boolean
}

export const NORMAL_TERMINAL_INPUT_MODES: TerminalInputModes = {
  applicationCursorKeys: false,
  applicationKeypad: false,
}

export function keyEventToShellBytes(
  evt: KeyEvent,
  modes: TerminalInputModes = NORMAL_TERMINAL_INPUT_MODES,
): string | null {
  if (isKittyModifierKeyEvent(evt)) return null
  const e = evt as KeyEvent & { sequence?: string; raw?: string }
  const seq = typeof e.sequence === "string" && e.sequence.length > 0 ? e.sequence : null
  const kittyInput =
    e.source === "kitty" ||
    (typeof e.raw === "string" && KITTY_CSI_U_RE.test(e.raw)) ||
    (seq != null && KITTY_CSI_U_RE.test(seq))
  if (seq != null && !kittyInput) return seq
  if (seq != null && !containsControlCharacter(seq) && !evt.ctrl && !e.option && !e.meta && !evt.super) return seq
  return synthesizeShellBytes(evt, modes)
}

function synthesizeShellBytes(evt: KeyEvent, modes: TerminalInputModes): string | null {
  const name = evt.name
  if (!name) return null

  if (evt.shift && name === "tab") return "\x1b[Z"
  if (evt.shift && (name === "return" || name === "enter" || name === "kpenter")) {
    return `\x1b[27;${legacyModifier(evt)};13~`
  }
  const functionKey = LEGACY_FUNCTION_KEYS[name]
  const xtermModifiedNamedKey = functionKey !== undefined || XTERM_MODIFIER_NAMED_KEYS.has(name)
  if ((evt.option || evt.meta) && !xtermModifiedNamedKey) {
    const inner = synthesizeShellBytes({ ...evt, option: false, meta: false } as KeyEvent, modes)
    return inner == null ? null : `\x1b${inner}`
  }

  if (functionKey) return legacyFunctionSequence(evt, functionKey)

  switch (name) {
    case "return":
    case "enter":
      return "\r"
    case "kpenter":
      return modes.applicationKeypad && legacyModifier(evt) === 1 ? "\x1bOM" : "\r"
    case "tab":
      return "\t"
    case "backspace":
      return "\x7f"
    case "delete":
    case "kpdelete":
      return legacyTildeSequence(evt, 3)
    case "insert":
    case "kpinsert":
      return legacyTildeSequence(evt, 2)
    case "up":
    case "kpup":
      return legacyCursorSequence(evt, "A", modes.applicationCursorKeys)
    case "down":
    case "kpdown":
      return legacyCursorSequence(evt, "B", modes.applicationCursorKeys)
    case "right":
    case "kpright":
      return legacyCursorSequence(evt, "C", modes.applicationCursorKeys)
    case "left":
    case "kpleft":
      return legacyCursorSequence(evt, "D", modes.applicationCursorKeys)
    case "home":
    case "kphome":
      return legacyCursorSequence(evt, "H", modes.applicationCursorKeys)
    case "end":
    case "kpend":
      return legacyCursorSequence(evt, "F", modes.applicationCursorKeys)
    case "pageup":
    case "kppageup":
      return legacyTildeSequence(evt, 5)
    case "pagedown":
    case "kppagedown":
      return legacyTildeSequence(evt, 6)
    case "clear":
      return "\x1b[E"
    case "escape":
      return "\x1b"
    case "space":
      return evt.ctrl ? "\x00" : " "
    default:
      if (name.length === 1) {
        if (evt.ctrl) {
          const lower = name.toLowerCase()
          const code = lower.charCodeAt(0)
          if (code >= 0x61 && code <= 0x7a) return String.fromCharCode(code - 0x60)
          const c0 = CTRL_PUNCT_C0[name]
          if (c0 != null) return c0
          return null
        }
        if (evt.super) return null
        if (evt.shift && name >= "a" && name <= "z") return name.toUpperCase()
        return name
      }
      return null
  }
}

export const COPY_CHORDS: readonly string[] = ["cmd+c", "ctrl+shift+c"]

export const DEFAULT_PAGE_SIZE = 10

export const TRAPPED_KEYS = ["ctrl+pageup", "ctrl+pagedown"] as const

const RESERVED_SPEC: ReadonlyArray<string | { id: string }> = [
  { id: "help.open" },
  { id: "focus.sidebar" },
  { id: "chat.tab.new" },
  { id: "chat.tab.close" },
  { id: "chat.tab.cycle-next" },
  { id: "chat.tab.cycle-prev" },
  { id: "chat.tab.goto" },
  { id: "chat.tab.rename" },
  "ctrl+e",
  "ctrl+f",
  { id: "workspace.split.right" },
  { id: "workspace.split.down" },
  { id: "workspace.split.focus-next" },
  { id: "focus.next" },
  { id: "terminal.reset" },
  { id: "attention.next" },
] as const

export const RESERVED_GLOBAL_CHORDS: readonly string[] = [
  ...new Set(RESERVED_SPEC.flatMap((entry) => (typeof entry === "string" ? [entry] : defaultChordsOf(entry.id)))),
]

export const PASSTHROUGH_NAMES: readonly string[] = [
  ..."abcdefghijklmnopqrstuvwxyz".split(""),
  ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split(""),
  ..."0123456789".split(""),
  ..." `~!@#$%^&*()-_=+[]{}\\|;:'\",.<>/?".split(""),
  "return",
  "enter",
  "space",
  "tab",
  "backspace",
  "delete",
  "up",
  "down",
  "left",
  "right",
  "home",
  "end",
  "pageup",
  "pagedown",
  "escape",
  "insert",
  "f1",
  "f2",
  "f3",
  "f4",
  "f5",
  "f6",
  "f7",
  "f8",
  "f9",
  "f10",
  "f11",
  "f12",
]

const PASSTHROUGH_MODIFIER_PREFIXES = ["", "ctrl+", "alt+", "shift+", "ctrl+shift+", "alt+shift+", "ctrl+alt+"] as const

export const PASSTHROUGH_CHORDS: readonly string[] = PASSTHROUGH_NAMES.flatMap((name) =>
  PASSTHROUGH_MODIFIER_PREFIXES.map((prefix) => `${prefix}${name}`),
).filter((chord) => !RESERVED_GLOBAL_CHORDS.includes(chord))

export function encodeWheel(
  modes: { mouseTracking: boolean; applicationCursorKeys: boolean; alternateScreen: boolean },
  direction: "up" | "down",
  col: number,
  row: number,
  shift = false,
): string | null {
  if (modes.mouseTracking && (modes.alternateScreen || shift)) {
    const btn = direction === "up" ? 64 : 65
    return `\x1b[<${btn};${Math.max(1, col)};${Math.max(1, row)}M`
  }
  if (modes.alternateScreen) {
    const arrow = modes.applicationCursorKeys
      ? direction === "up"
        ? "\x1bOA"
        : "\x1bOB"
      : direction === "up"
        ? "\x1b[A"
        : "\x1b[B"
    return arrow.repeat(3)
  }
  return null
}

export type MouseTransition = "down" | "up" | "drag" | "move"

export function encodeMouseButton(
  modes: { mouseTracking: "none" | "x10" | "vt200" | "drag" | "any" },
  kind: MouseTransition,
  button: 0 | 1 | 2,
  col: number,
  row: number,
  modifiers?: { shift?: boolean; alt?: boolean; ctrl?: boolean },
): string | null {
  if (modes.mouseTracking === "none") return null
  if (kind === "drag" && modes.mouseTracking !== "drag" && modes.mouseTracking !== "any") return null
  if (kind === "move" && modes.mouseTracking !== "any") return null
  let code: number = kind === "move" ? 35 : button
  if (kind === "drag") code += 32
  if (modifiers?.shift) code += 4
  if (modifiers?.alt) code += 8
  if (modifiers?.ctrl) code += 16
  return `\x1b[<${code};${Math.max(1, col)};${Math.max(1, row)}${kind === "up" ? "m" : "M"}`
}
