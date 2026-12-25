import { expect, test } from "bun:test"
import { EarlyKeys, earlyKey } from "../src/terminal/input/early-keys.ts"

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
  keys.hand("T1::tab-1", (key) => got.push(key))
  keys.hand("T1::tab-1", (key) => got.push(key))
  keys.drop()
  expect(got).toEqual(["l", "s", "\r"])
  expect(lost).toEqual([])
})

test("they never reach another session, and leaving says what was lost", () => {
  const { keys, lost } = typed("T1::tab-1", "ls\r")
  const got: string[] = []
  keys.hand("T2::tab-1", (key) => got.push(key))
  expect(got).toEqual([])
  expect(lost).toEqual(["ls\r"])
})

test("only what a person types is kept: shortcuts and keys another handler took are not", () => {
  expect(["a", "Enter", "Backspace"].map((key) => earlyKey(press(key)))).toEqual(["a", "\r", "\x7f"])
  expect(earlyKey(press("k", { metaKey: true }))).toBeNull()
  expect(earlyKey(press("a", { defaultPrevented: true }))).toBeNull()
  expect(earlyKey(press("ArrowDown"))).toBeNull()
})
