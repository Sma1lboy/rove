import { afterAll, beforeEach, expect, test } from "bun:test"
import { keptMap } from "../src/lib/kept/kept-map.ts"

const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage")
const box = new Map<string, string>()
let full = false
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => box.get(key) ?? null,
    setItem(key: string, value: string) {
      if (full) throw new DOMException("full", "QuotaExceededError")
      box.set(key, value)
    },
  },
})
afterAll(() => {
  if (before) Object.defineProperty(globalThis, "localStorage", before)
  else Reflect.deleteProperty(globalThis, "localStorage")
})
beforeEach(() => {
  box.clear()
  full = false
})

const number = (value: unknown): value is number => typeof value === "number"
const open = (max = 3) => keptMap("k", max, number)
const leave = () => globalThis.dispatchEvent(new Event("pagehide"))

test("a reload finds the newest entries, and nothing is written before the page goes quiet or away", () => {
  const map = open()
  for (const [key, value] of Object.entries({ a: 1, b: 2, c: 3, d: 4 })) map.set(key, value)
  expect(box.size).toBe(0)
  leave()
  expect(open().keys()).toEqual(["b", "c", "d"])
})

test("two windows keep each other's entries, and a dropped one stays dropped", () => {
  open().set("t1/a", 1)
  leave()
  const [one, two] = [open(), open()]
  one.set("one", 1)
  one.drop("t1/")
  two.set("two", 2)
  leave()
  expect(open().keys().sort()).toEqual(["one", "two"])
})

test("full or damaged storage leaves the map working", () => {
  box.set("k", '{"a":"x","b":2}')
  const map = open()
  expect(map.keys()).toEqual(["b"])
  full = true
  map.set("c", 3)
  leave()
  expect(map.get("c")).toBe(3)
  box.set("k", "{")
  expect(open().keys()).toEqual([])
})
