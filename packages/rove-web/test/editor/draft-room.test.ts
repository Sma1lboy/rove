import { expect, test } from "bun:test"
import { windowDrafts } from "../../src/editor/drafts/window-drafts.ts"
import type { Drafts } from "../../src/editor/text-drafts.ts"
import { draft, storage, windows } from "../fixtures/draft-storage.ts"

const KB = 1000

function phone(room: number) {
  const { shared, tab, load } = windows()
  const slots = () => Array.from({ length: shared.length }, (_, i) => shared.key(i) as string)
  const used = () => slots().reduce((sum, key) => sum + key.length + (shared.getItem(key)?.length ?? 0), 0)
  const small = {
    ...shared,
    get length() {
      return shared.length
    },
    setItem: (key: string, value: string) => {
      const before = shared.getItem(key)
      const freed = before === null ? 0 : key.length + before.length
      if (used() - freed + key.length + value.length > room) throw new Error("full")
      shared.setItem(key, value)
    },
  }
  let clock = 0
  const type = (key: string, text: string, session = tab) => {
    const page = windowDrafts(session, small).drafts
    page.take(key)
    const now = Date.now
    clock += 1000
    Date.now = () => now() + clock
    page.set(key, draft(text))
    page.flush()
    Date.now = now
    return page
  }
  const killed = (times: number, size: number) => {
    for (let i = 1; i <= times; i++) type("k", `${i} `.padEnd(size, "x"))
  }
  return { shared, tab, load, type, killed, copies: () => slots().map((key) => [key, shared.getItem(key)]) }
}

const isUnstored = (page: Drafts) => page.unstored.get().size > 0

test("text never saved survives twenty pages ended by the phone with room for two copies", () => {
  const { tab, load, copies, killed } = phone(25 * KB)
  killed(20, 10 * KB)
  expect(load(tab).take("k")).toEqual(draft("20 ".padEnd(10 * KB, "x")))
  expect(copies().length).toBe(2)
})

test("a text that fits nowhere leaves every older copy as it was and says it is not stored", () => {
  const { copies, type, killed } = phone(40 * KB)
  killed(3, 10 * KB)
  const before = copies()
  expect(before.length).toBe(3)
  const page = type("k", "y".repeat(50 * KB))
  expect(isUnstored(page)).toBe(true)
  expect(copies().sort()).toEqual(before.sort())
  page.set("k", draft("short"))
  page.flush()
  expect(isUnstored(page)).toBe(false)
})

test("with room, no older copy goes", () => {
  const { copies, killed } = phone(1000 * KB)
  killed(20, 10 * KB)
  expect(copies().length).toBe(20)
})

test("text typed in one file takes the room of outdated copies of another, never of its newest", () => {
  const { tab, load, type, killed, copies } = phone(5000 * KB)
  killed(9, 500 * KB)
  expect(isUnstored(type("b", "b".repeat(600 * KB)))).toBe(false)
  expect(load(tab).take("b")?.text).toBe("b".repeat(600 * KB))
  expect(load(tab).take("k")?.text).toBe("9 ".padEnd(500 * KB, "x"))
  expect(copies().length).toBe(9)
})

test("another file's copies all come back when the text still has no room", () => {
  const { type, killed, copies } = phone(50 * KB)
  killed(4, 10 * KB)
  const before = copies()
  expect(isUnstored(type("b", "b".repeat(45 * KB)))).toBe(true)
  expect(copies().sort()).toEqual(before.sort())
})

test("what an unrelated window stored is no room for another file", () => {
  const { type, killed, copies, load, tab } = phone(40 * KB)
  killed(2, 10 * KB)
  const other = storage()
  type("k", "z".repeat(10 * KB), other)
  const before = copies()
  expect(isUnstored(type("b", "b".repeat(20 * KB), other))).toBe(true)
  expect(copies().sort()).toEqual(before.sort())
  expect(load(tab).take("k")?.text).toBe("2 ".padEnd(10 * KB, "x"))
})

test("a closed text stored late and then dropped in another window is held here", () => {
  const { shared, tab, load } = windows()
  let full = true
  const room = {
    ...shared,
    get length() {
      return shared.length
    },
    setItem: (key: string, value: string) => {
      if (full) throw new Error("full")
      shared.setItem(key, value)
    },
  }
  const page = windowDrafts(tab, room).drafts
  page.set("k", draft("typed"))
  page.leave("k")
  expect(isUnstored(page)).toBe(true)
  full = false
  page.flush()
  const other = load(storage())
  expect(other.take("k")?.text).toBe("typed")
  other.delete("k")
  expect(page.take("k")).toEqual({ ...draft("typed"), held: true })
})

test("an open text another window handled keeps its copy when a second file has no room", () => {
  const { tab, load, type, copies } = phone(30 * KB)
  const page = type("k", "a".repeat(10 * KB))
  const other = load(storage())
  other.take("k")
  other.delete("k")
  page.set("b", draft("b".repeat(25 * KB)))
  page.flush()
  expect([...page.unstored.get()]).toEqual(["b"])
  expect(copies().some(([, text]) => text?.includes("aaaa"))).toBe(true)
  expect(load(tab).take("k")?.text).toBe("a".repeat(10 * KB))
})
