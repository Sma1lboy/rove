import { afterEach, beforeEach, expect, test } from "bun:test"
import type { TaskRow } from "rove-bridge/protocol"
import { hud, hudPush } from "../src/keys/prefix-state.ts"
import { DEFAULT_USER_KEYS, userKeys } from "../src/keys/user-keys.ts"
import { tabAtMenu } from "../src/split/tab-at-menu.ts"
import { EarlyKeys, catchEarlyKeys, earlyKey } from "../src/terminal/input/early-keys.ts"

const press = (key: string, more: object = {}) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  isComposing: false,
  defaultPrevented: false,
  ...more,
})

function typed(stream: string, text: string) {
  const lost: string[] = []
  const keys = new EarlyKeys(stream, (said) => lost.push(said))
  for (const key of text) keys.take(key)
  return { keys, lost }
}

test("keys typed before the terminal is there reach it once, in order", () => {
  const { keys, lost } = typed("T1::tab-1", "ls\r")
  const got: string[] = []
  keys.hand({ stream: "T1::tab-1", asking: false }, (key) => got.push(key))
  keys.hand({ stream: "T1::tab-1", asking: false }, (key) => got.push(key))
  keys.drop()
  expect(got).toEqual(["l", "s", "\r"])
  expect(lost).toEqual([])
})

test("they never reach another session, and leaving says what was lost", () => {
  const { keys, lost } = typed("T1::tab-1", "ls\r")
  const got: string[] = []
  keys.hand({ stream: "T2::tab-1", asking: false }, (key) => got.push(key))
  expect(got).toEqual([])
  expect(lost).toEqual(["ls\r"])
})

test("a session waiting for an answer does not get them, so an early Enter picks nothing", () => {
  const { keys, lost } = typed("T1::tab-1", "go\r")
  const got: string[] = []
  const task = { tabStatus: { "tab-1": { kind: "needs-input" } } } as unknown as TaskRow
  keys.hand({ stream: "T1::tab-1", asking: tabAtMenu(task, "tab-1", "leaf-1") }, (key) => got.push(key))
  expect(got).toEqual([])
  expect(lost).toEqual(["go\r"])
})

test("only what a person types is kept: shortcuts and keys another handler took are not", () => {
  expect(["a", "Enter", "Backspace"].map((key) => earlyKey(press(key)))).toEqual(["a", "\r", "\x7f"])
  expect(earlyKey(press("k", { metaKey: true }))).toBeNull()
  expect(earlyKey(press("a", { defaultPrevented: true }))).toBeNull()
  expect(earlyKey(press("ArrowDown"))).toBeNull()
})

const savedWindow = Object.getOwnPropertyDescriptor(globalThis, "window")
let taken: string[] = []
let stop = () => {}

beforeEach(() => {
  Object.defineProperty(globalThis, "window", { value: new EventTarget(), configurable: true, writable: true })
  taken = []
  stop = catchEarlyKeys(
    () => true,
    (key) => taken.push(key),
  )
})

afterEach(() => {
  stop()
  hud.set({ guide: null, entries: [] })
  userKeys.set(DEFAULT_USER_KEYS)
  if (savedWindow) Object.defineProperty(globalThis, "window", savedWindow)
  else Reflect.deleteProperty(globalThis, "window")
})

function hit(key: string, more: object = {}): Event {
  const event = new Event("keydown", { cancelable: true })
  for (const [name, value] of Object.entries({ ...press(key), ...more }))
    if (name !== "defaultPrevented") Object.defineProperty(event, name, { value })
  window.dispatchEvent(event)
  return event
}

const waitForSecond = () => hud.set({ guide: { kind: "prefix", armedAt: Date.now() }, entries: [] })

test("the second stroke of any prefix shortcut is left to the shortcut", () => {
  for (const key of ["g", "?", "1", "Enter", "Backspace"]) {
    waitForSecond()
    expect(hit(key).defaultPrevented).toBe(false)
  }
  expect(taken).toEqual([])
})

test("after a prefix that was given up, typing is kept again", () => {
  waitForSecond()
  hit("Escape")
  hud.set({ guide: null, entries: [] })
  hit("l")
  expect(taken).toEqual(["l"])
})

test("what is typed for the box a shortcut opens is not kept for the terminal", () => {
  waitForSecond()
  hit("g")
  hudPush("g", "files.quickOpen")
  for (const key of ["a", ".", "Enter"]) hit(key)
  expect(taken).toEqual([])
})

test("the same goes for a shortcut of one stroke, but not for a key nobody took", async () => {
  hit("c", { ctrlKey: true })
  await Bun.sleep(1)
  hit("l")
  hit("k", { metaKey: true }).preventDefault()
  await Bun.sleep(1)
  hit("s")
  expect(taken).toEqual(["l"])
})

test("a prefix the user changed to a plain key is not typed either", () => {
  userKeys.set({ ...DEFAULT_USER_KEYS, prefix: { key: "`", firstStrokes: ["`"], timeoutMs: 5000 } })
  expect(hit("`").defaultPrevented).toBe(false)
  hit("a")
  expect(taken).toEqual(["a"])
})

test("after Tab moves the focus the keys go where it went, unless typing had begun", () => {
  hit("Tab")
  expect(hit("/").defaultPrevented).toBe(false)
  expect(hit("Enter").defaultPrevented).toBe(false)
  expect(taken).toEqual([])
  stop()
  stop = catchEarlyKeys(
    () => true,
    (key) => taken.push(key),
  )
  for (const key of ["l", "Tab", "s"]) hit(key)
  expect(taken).toEqual(["l", "s"])
})
