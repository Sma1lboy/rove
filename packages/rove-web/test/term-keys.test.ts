import { expect, test } from "bun:test"
import {
  type BrowserReservedKeyEvent,
  TERM_KEYS,
  ctrlChord,
  isBrowserReservedKey,
  isShiftEnter,
  keyPages,
  macDeleteKey,
} from "../src/terminal/term-keys.ts"

test("Shift+Enter is the engine's newline, but not as an IME commit or with another modifier", () => {
  const press = {
    key: "Enter",
    shiftKey: true,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    isComposing: false,
    keyCode: 13,
  }
  expect(isShiftEnter(press)).toBe(true)
  expect(isShiftEnter({ ...press, shiftKey: false })).toBe(false)
  expect(isShiftEnter({ ...press, isComposing: true })).toBe(false)
  expect(isShiftEnter({ ...press, keyCode: 229 })).toBe(false)
  expect(isShiftEnter({ ...press, metaKey: true })).toBe(false)
})

test("the touch Ctrl key turns the next typed character into its control byte", () => {
  expect(ctrlChord("c")).toBe("\x03")
  expect(ctrlChord("C")).toBe("\x03")
  expect(ctrlChord("[")).toBe("\x1b")
  expect(ctrlChord(" ")).toBe("\x00")
  expect(ctrlChord("1")).toBe("1")
  expect(ctrlChord("ab")).toBe("ab")
})

test("arrow keys follow the app's cursor-key mode", () => {
  const up = TERM_KEYS.find((key) => key.id === "up")
  expect(up?.bytes(false)).toBe("\x1b[A")
  expect(up?.bytes(true)).toBe("\x1bOA")
})

test("the key row's first page is six keys, and every key is on exactly one page", () => {
  const { first, rest } = keyPages(false)
  expect(first.map((key) => key.cap)).toEqual(["esc", "⇧tab", "^C", "↑", "↓", "⏎"])
  expect([...first, ...rest].map((key) => key.id).sort()).toEqual(TERM_KEYS.map((key) => key.id).sort())
})

test("at a menu the digits lead, with esc and Enter, and nothing else is lost", () => {
  const { first, rest } = keyPages(true)
  expect(first.map((key) => key.cap)).toEqual(["1", "2", "3", "4", "esc", "⏎"])
  expect(rest.map((key) => key.cap)).toEqual(["tab", "⇧tab", "^C", "↑", "↓", "←", "→"])
})

const key = (over: Partial<BrowserReservedKeyEvent> & { key: string; code: string }): BrowserReservedKeyEvent => ({
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...over,
})

test("browser and system shortcuts bypass the terminal on macOS and Windows/Linux", () => {
  const macReserved: BrowserReservedKeyEvent[] = [
    key({ key: "r", code: "KeyR", metaKey: true }),
    key({ key: "R", code: "KeyR", metaKey: true, shiftKey: true }),
    key({ key: "l", code: "KeyL", metaKey: true }),
    key({ key: "t", code: "KeyT", metaKey: true }),
    key({ key: "w", code: "KeyW", metaKey: true }),
    key({ key: "n", code: "KeyN", metaKey: true }),
    key({ key: "q", code: "KeyQ", metaKey: true }),
    key({ key: "1", code: "Digit1", metaKey: true }),
    key({ key: "9", code: "Digit9", metaKey: true }),
    key({ key: "ˆ", code: "KeyI", metaKey: true, altKey: true }),
    key({ key: "=", code: "Equal", metaKey: true }),
    key({ key: "+", code: "Equal", metaKey: true, shiftKey: true }),
    key({ key: "-", code: "Minus", metaKey: true }),
    key({ key: "0", code: "Digit0", metaKey: true }),
    key({ key: "v", code: "KeyV", metaKey: true }),
  ]
  for (const press of macReserved) expect(isBrowserReservedKey(press, true)).toBe(true)

  const crossPlatformReserved: BrowserReservedKeyEvent[] = [
    key({ key: "R", code: "KeyR", ctrlKey: true, shiftKey: true }),
    key({ key: "I", code: "KeyI", ctrlKey: true, shiftKey: true }),
    key({ key: "J", code: "KeyJ", ctrlKey: true, shiftKey: true }),
    key({ key: "T", code: "KeyT", ctrlKey: true, shiftKey: true }),
    key({ key: "N", code: "KeyN", ctrlKey: true, shiftKey: true }),
    key({ key: "W", code: "KeyW", ctrlKey: true, shiftKey: true }),
    key({ key: "Q", code: "KeyQ", ctrlKey: true, shiftKey: true }),
    key({ key: "V", code: "KeyV", ctrlKey: true, shiftKey: true }),
    key({ key: "Tab", code: "Tab", ctrlKey: true }),
    key({ key: "Tab", code: "Tab", ctrlKey: true, shiftKey: true }),
    key({ key: "F5", code: "F5" }),
    key({ key: "F5", code: "F5", ctrlKey: true }),
    key({ key: "F5", code: "F5", shiftKey: true }),
    key({ key: "F11", code: "F11" }),
    key({ key: "F12", code: "F12" }),
    key({ key: "+", code: "Equal", ctrlKey: true, shiftKey: true }),
  ]
  for (const press of crossPlatformReserved) {
    expect(isBrowserReservedKey(press, false)).toBe(true)
    expect(isBrowserReservedKey(press, true)).toBe(true)
  }

  const nonMacZoom: BrowserReservedKeyEvent[] = [
    key({ key: "=", code: "Equal", ctrlKey: true }),
    key({ key: "-", code: "Minus", ctrlKey: true }),
    key({ key: "0", code: "Digit0", ctrlKey: true }),
    key({ key: "+", code: "NumpadAdd", ctrlKey: true }),
    key({ key: "-", code: "NumpadSubtract", ctrlKey: true }),
    key({ key: "0", code: "Numpad0", ctrlKey: true }),
  ]
  for (const press of nonMacZoom) {
    expect(isBrowserReservedKey(press, false)).toBe(true)
    expect(isBrowserReservedKey(press, true)).toBe(false)
  }
})

test("shell control keys, terminal chords, and bare modifiers still reach the terminal", () => {
  const toTerminal: BrowserReservedKeyEvent[] = [
    key({ key: "c", code: "KeyC", ctrlKey: true }),
    key({ key: "d", code: "KeyD", ctrlKey: true }),
    key({ key: "z", code: "KeyZ", ctrlKey: true }),
    key({ key: "r", code: "KeyR", ctrlKey: true }),
    key({ key: "l", code: "KeyL", ctrlKey: true }),
    key({ key: "a", code: "KeyA", ctrlKey: true }),
    key({ key: "w", code: "KeyW", ctrlKey: true }),
    key({ key: "n", code: "KeyN", ctrlKey: true }),
    key({ key: "t", code: "KeyT", ctrlKey: true }),
    key({ key: "1", code: "Digit1", ctrlKey: true }),
    key({ key: "_", code: "Minus", ctrlKey: true, shiftKey: true }),
    key({ key: "@", code: "Digit2", ctrlKey: true, shiftKey: true }),
    key({ key: "^", code: "Digit6", ctrlKey: true, shiftKey: true }),
    key({ key: "C", code: "KeyC", ctrlKey: true, shiftKey: true }),
    key({ key: "b", code: "KeyB", altKey: true }),
    key({ key: "ArrowLeft", code: "ArrowLeft", altKey: true }),
    key({ key: "F1", code: "F1" }),
    key({ key: "F4", code: "F4" }),
    key({ key: "F7", code: "F7" }),
    key({ key: "F10", code: "F10" }),
    key({ key: "Enter", code: "Enter", shiftKey: true }),
    key({ key: "a", code: "KeyA" }),
    key({ key: "Meta", code: "MetaLeft", metaKey: true }),
    key({ key: "Control", code: "ControlLeft", ctrlKey: true }),
    key({ key: "Shift", code: "ShiftLeft", shiftKey: true }),
    key({ key: "Alt", code: "AltLeft", altKey: true }),
  ]
  for (const press of toTerminal) {
    expect(isBrowserReservedKey(press, true)).toBe(false)
    expect(isBrowserReservedKey(press, false)).toBe(false)
  }
})

test("macOS ⌘⌫ and ⌃⌫ reach the terminal as ^U and ^W, like Ghostty, iTerm and Warp", () => {
  const cmd = key({ key: "Backspace", code: "Backspace", metaKey: true })
  const ctrl = key({ key: "Backspace", code: "Backspace", ctrlKey: true })
  expect(macDeleteKey(cmd, true)).toEqual({ code: "KeyU", key: "u" })
  expect(macDeleteKey(ctrl, true)).toEqual({ code: "KeyW", key: "w" })
  expect(ctrlChord(macDeleteKey(cmd, true)!.key)).toBe("\x15")
  expect(ctrlChord(macDeleteKey(ctrl, true)!.key)).toBe("\x17")
  expect(macDeleteKey(cmd, false)).toBeNull()
  expect(macDeleteKey(ctrl, false)).toBeNull()
  expect(macDeleteKey(key({ key: "Backspace", code: "Backspace", altKey: true }), true)).toBeNull()
  expect(macDeleteKey(key({ key: "Backspace", code: "Backspace" }), true)).toBeNull()
  expect(macDeleteKey(key({ key: "Backspace", code: "Backspace", metaKey: true, shiftKey: true }), true)).toBeNull()
})
