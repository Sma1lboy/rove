import { expect, test } from "bun:test"
import { textDrafts, windowDrafts } from "../src/editor/text-drafts.ts"
import { storage } from "./fixtures/draft-storage.ts"

const draft = (text: string) => ({ text, base: null, held: false })

test("a draft the browser has no room for is known", () => {
  const drafts = textDrafts(storage(10), "one")
  drafts.set("k", { text: "far too long", base: null, held: false })
  drafts.flush()
  expect(drafts.unstored()).toBe(true)
  drafts.delete("k")
  expect(drafts.unstored()).toBe(false)
})

test("after two crashes the newest text is offered, and saving it leaves no older one to come back", async () => {
  const disks = storage()
  const x = textDrafts(disks, "x")
  x.set("k", draft("old"))
  x.flush()
  await Bun.sleep(2)
  const y = textDrafts(disks, "y")
  expect(y.take("k")?.text).toBe("old")
  y.set("k", draft("newer"))
  y.flush()
  const z = textDrafts(disks, "z")
  expect(z.take("k")?.text).toBe("newer")
  const reloaded = textDrafts(disks, "y")
  reloaded.take("k")
  reloaded.delete("k")
  expect(textDrafts(disks, "w").take("k")).toBeUndefined()
})

test("a window that is still open does not lose its text when another one takes it over and saves", async () => {
  const disks = storage()
  const a = textDrafts(disks, "a")
  a.set("k", draft("typed in a"))
  a.flush()
  const b = textDrafts(disks, "b")
  b.take("k")
  b.delete("k")
  a.flush()
  expect(textDrafts(disks, "a").take("k")?.text).toBe("typed in a")
  await Bun.sleep(2)
  const c = textDrafts(disks, "c")
  c.take("k")
  a.set("k", draft("typed on in a"))
  a.flush()
  c.delete("k")
  expect(textDrafts(disks, "a").take("k")?.text).toBe("typed on in a")
})

test("a browser that keeps nothing is known", () => {
  const drafts = textDrafts(null, "one")
  drafts.set("k", draft("mine"))
  drafts.flush()
  expect(drafts.unstored()).toBe(true)
})

test("text a tab of the last release typed after it was taken over stays", () => {
  const disks = storage()
  const old = (text: string) => disks.setItem("rove.web.textDraft old k", JSON.stringify(draft(text)))
  old("typed")
  const next = textDrafts(disks, "next")
  expect(next.take("k")?.text).toBe("typed")
  old("typed on")
  next.delete("k")
  expect(textDrafts(disks, "w").take("k")?.text).toBe("typed on")
})

test("after a crash the text is known before the file is opened, and follows a rename", () => {
  const disks = storage()
  const crashed = textDrafts(disks, "crashed")
  crashed.set("k", draft("mine"))
  crashed.flush()
  const next = textDrafts(disks, "next")
  expect(next.has("k")).toBe(true)
  next.move("k", "renamed")
  expect(next.has("k")).toBe(false)
  expect(next.take("renamed")?.text).toBe("mine")
})

function limited(shared: ReturnType<typeof storage>) {
  let room = Number.POSITIVE_INFINITY
  const full = {
    ...shared,
    get length() {
      return shared.length
    },
    setItem: (key: string, value: string) => {
      if (shared.length >= room && shared.getItem(key) === null) throw new Error("full")
      shared.setItem(key, value)
    },
  }
  const fill = () => {
    room = shared.length
  }
  return { full, fill }
}

function windows() {
  const shared = storage()
  const load = (session: ReturnType<typeof storage>) => windowDrafts(session, shared).drafts
  const duplicate = (tab: ReturnType<typeof storage>) => {
    const copy = storage()
    for (let i = 0; i < tab.length; i++) copy.setItem(tab.key(i) as string, tab.getItem(tab.key(i) as string) as string)
    return copy
  }
  const write = (page: ReturnType<typeof load>, text: string) => {
    page.set("k", draft(text))
    page.flush()
  }
  return { shared, tab: storage(), load, duplicate, write }
}

test("text stays this window's own over several reloads, opened or not, and a save removes every copy", () => {
  const { shared, tab, write } = windows()
  let page = windowDrafts(tab, shared)
  const reload = () => {
    page.drafts.flush()
    page.claim(true)
    page = windowDrafts(tab, shared)
  }
  write(page.drafts, "one")
  reload()
  reload()
  expect(page.drafts.take("k")).toEqual(draft("one"))
  page.drafts.flush()
  expect(shared.length).toBe(1)
  write(page.drafts, "two")
  reload()
  expect(page.drafts.take("k")).toEqual(draft("two"))
  page.drafts.delete("k")
  expect(shared.length).toBe(0)
})

test("a save in the duplicate leaves the text for the tab it came from, and offers it to nobody else", () => {
  for (const typed of ["copy", undefined]) {
    const { tab, load, duplicate, write } = windows()
    write(load(tab), "tab")
    const session = duplicate(tab)
    const second = load(session)
    second.take("k")
    if (typed) write(second, typed)
    second.delete("k")
    expect(second.take("k")).toBeUndefined()
    expect(load(session).take("k")).toBeUndefined()
    expect(load(storage()).take("k")).toBeUndefined()
    expect(load(tab).take("k")).toEqual({ ...draft("tab"), held: true })
  }
})

test("a page the system ended twice asks about nothing after a save, and its old copies go within days", () => {
  const { shared, tab, load, write } = windows()
  for (const text of ["one", "two", "three"]) {
    const page = load(tab)
    page.take("k")
    write(page, text)
  }
  const last = load(tab)
  expect(last.take("k")).toEqual(draft("three"))
  last.delete("k")
  expect(load(tab).take("k")).toBeUndefined()
  expect(load(storage()).take("k")).toBeUndefined()
  const now = Date.now
  Date.now = () => now() + 8 * 24 * 60 * 60 * 1000
  load(storage())
  Date.now = now
  expect(shared.length).toBe(0)
})

test("what a tab types after its older text was handled is offered, and no cleaning takes it", () => {
  const { shared, tab, load, duplicate, write } = windows()
  const first = load(tab)
  write(first, "old")
  const second = load(duplicate(tab))
  second.take("k")
  second.delete("k")
  const now = Date.now
  Date.now = () => now() + 1000
  write(first, "newer")
  const newer = { ...draft("newer"), held: true }
  expect(load(storage()).take("k")).toEqual(newer)
  Date.now = () => now() + 8 * 24 * 60 * 60 * 1000
  expect(load(storage()).take("k")).toEqual(newer)
  Date.now = now
  const { full, fill } = limited(shared)
  fill()
  const other = windowDrafts(storage(), full).drafts
  other.set("other", draft("no room"))
  other.flush()
  expect(other.unstored()).toBe(true)
  expect(load(storage()).take("k")).toEqual(newer)
})

test("a full storage gives up handled texts only", () => {
  const { shared, tab, load, duplicate, write } = windows()
  const first = load(tab)
  write(first, "handled")
  const second = load(duplicate(tab))
  second.take("k")
  second.delete("k")
  second.set("open", draft("not handled"))
  second.flush()
  const { full, fill } = limited(shared)
  fill()
  const other = windowDrafts(storage(), full).drafts
  other.set("other", draft("new"))
  other.flush()
  expect(other.unstored()).toBe(false)
  expect(load(tab).take("k")).toBeUndefined()
  expect(load(storage()).take("open")?.text).toBe("not handled")
  expect(load(storage()).take("other")?.text).toBe("new")
})

test("duplicates never write over the tab they came from, even when it never runs again", () => {
  const { tab, load, duplicate, write } = windows()
  write(load(tab), "tab")
  const one = duplicate(tab)
  write(load(one), "one")
  const two = duplicate(tab)
  const second = load(two)
  expect(second.take("k")).toEqual(draft("tab"))
  write(second, "two")
  expect(load(tab).take("k")).toEqual(draft("tab"))
  expect(load(one).take("k")).toEqual(draft("one"))
  expect(load(two).take("k")).toEqual(draft("two"))
})

test("what the first tab types after it was duplicated is not the duplicate's own", () => {
  const { tab, load, duplicate, write } = windows()
  const first = load(tab)
  write(first, "before")
  const copy = duplicate(tab)
  const second = load(copy)
  expect(second.take("k")).toEqual(draft("before"))
  const now = Date.now
  Date.now = () => now() + 1000
  write(first, "after")
  Date.now = now
  second.flush()
  expect(load(copy).take("k")).toEqual(draft("before"))
  expect(load(duplicate(copy)).take("k")?.text).toBe("before")
})

test("text saved in one of the two does not come back in the other, and unsaved text stays", () => {
  const { shared, tab, load, duplicate, write } = windows()
  const first = load(tab)
  write(first, "both")
  const copy = duplicate(tab)
  const unopened = load(copy)
  first.delete("k")
  expect(unopened.take("k")).toBeUndefined()
  write(unopened, "copy")
  write(first, "tab")
  first.delete("k")
  expect(load(copy).take("k")).toEqual(draft("copy"))
  expect(shared.length).toBe(1)
})

test("a page brought back by the back button keeps apart from the one after it", () => {
  const { shared, tab, load, write } = windows()
  const a = windowDrafts(tab, shared)
  write(a.drafts, "a")
  const b = windowDrafts(tab, shared)
  write(b.drafts, "b")
  a.claim()
  write(a.drafts, "a2")
  b.claim()
  expect(load(tab).take("k")?.text).toBe("b")
})

test("text dropped in a duplicate is never its own again, even when the page ends without leaving", () => {
  const { tab, load, duplicate, write } = windows()
  write(load(tab), "tab")
  const copy = duplicate(tab)
  const second = load(copy)
  second.take("k")
  write(second, "copy")
  second.delete("k")
  expect(load(copy).take("k")).toBeUndefined()
})

test("reloads with an edit in between keep one copy, also when there is no room for two", () => {
  const { shared, tab, write } = windows()
  const small = {
    ...shared,
    get length() {
      return shared.length
    },
    setItem: (key: string, value: string) => {
      if (shared.length > 0 && shared.getItem(key) === null) throw new Error("full")
      shared.setItem(key, value)
    },
  }
  for (const room of [shared, small])
    for (const text of ["one", "two", "three"]) {
      const page = windowDrafts(tab, room)
      write(page.drafts, text)
      expect(page.drafts.unstored()).toBe(false)
      page.claim(true)
      expect(shared.length).toBe(1)
      expect(windowDrafts(storage(), room).drafts.take("k")?.text).toBe(text)
    }
})

test("a window named by the version before this one still knows its text", () => {
  const { shared, tab, load, write } = windows()
  tab.setItem("rove.web.textWindow", "a1b2")
  write(textDrafts(shared, "a1b2"), "mine")
  expect(load(tab).take("k")).toEqual(draft("mine"))
})

test("a rename replaces the unsaved text an earlier page left at the new path", () => {
  const { shared, tab } = windows()
  const first = windowDrafts(tab, shared)
  first.drafts.set("to", draft("old"))
  first.drafts.flush()
  first.claim(true)
  const { drafts } = windowDrafts(tab, shared)
  drafts.set("from", draft("moved"))
  drafts.move("from", "to")
  drafts.delete("to")
  expect(shared.length).toBe(0)
})

test("a text typed over is not this window's own again after another window saved the newer one", () => {
  const { tab, load, write } = windows()
  write(load(tab), "old")
  const page = load(tab)
  page.take("k")
  const now = Date.now
  Date.now = () => now() + 1000
  write(page, "new")
  Date.now = now
  page.leave("k")
  const other = load(storage())
  expect(other.take("k")?.text).toBe("new")
  other.delete("k")
  expect(page.take("k")).toEqual({ ...draft("new"), held: true })
})

test("a text another window took over stays with its own window, held, until days later", () => {
  const { shared, tab, load, write } = windows()
  const page = load(tab)
  write(page, "typed")
  page.leave("k")
  const other = load(storage())
  other.take("k")
  write(other, "over it")
  other.delete("k")
  expect(page.take("k")).toEqual({ ...draft("typed"), held: true })
  const now = Date.now
  Date.now = () => now() + 8 * 24 * 60 * 60 * 1000
  expect(load(tab).take("k")?.text).toBe("typed")
  load(storage())
  Date.now = now
  expect(shared.length).toBe(0)
})

test("a full storage swaps a page's own text before it gives up a handled one", () => {
  const { shared, tab, load, duplicate, write } = windows()
  write(load(tab), "tab")
  const second = load(duplicate(tab))
  second.take("k")
  second.delete("k")
  const { full, fill } = limited(shared)
  const session = storage()
  const first = windowDrafts(session, full)
  first.drafts.set("big", draft("one"))
  first.drafts.flush()
  first.claim(true)
  fill()
  const next = windowDrafts(session, full).drafts
  next.set("big", draft("two"))
  next.flush()
  expect(next.unstored()).toBe(false)
  expect(load(tab).take("k")?.text).toBe("tab")
  next.set("more", draft("three"))
  next.flush()
  expect(next.unstored()).toBe(false)
  expect(next.take("big")?.text).toBe("two")
})

test("a renamed text is stored at once", () => {
  const { tab, load, write } = windows()
  const page = load(tab)
  write(page, "typed")
  page.move("k", "renamed")
  expect(load(tab).take("renamed")).toEqual(draft("typed"))
  expect(load(tab).take("k")).toBeUndefined()
})

function killed(times: number, room: number) {
  const { shared, tab, load } = windows()
  const drafts = () => Array.from({ length: shared.length }, (_, i) => shared.key(i) as string)
  const used = () => drafts().reduce((sum, key) => sum + key.length + (shared.getItem(key)?.length ?? 0), 0)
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
  const now = Date.now
  const type = (i: number, text: string) => {
    const page = windowDrafts(tab, small).drafts
    page.take("k")
    Date.now = () => now() + i * 1000
    page.set("k", draft(text))
    page.flush()
    Date.now = now
    return page
  }
  for (let i = 1; i <= times; i++) type(i, `${i} `.padEnd(10_000, "x"))
  return { shared, tab, load, type, copies: () => drafts().map((key) => [key, shared.getItem(key)]) }
}

test("text never saved survives twenty pages ended by the phone with room for two copies", () => {
  const { tab, load, copies } = killed(20, 25_000)
  expect(load(tab).take("k")).toEqual(draft("20 ".padEnd(10_000, "x")))
  expect(copies().length).toBe(2)
})

test("a text that fits nowhere leaves every older copy as it was and says it is not stored", () => {
  const { copies, type } = killed(3, 40_000)
  const before = copies()
  expect(before.length).toBe(3)
  const page = type(4, "y".repeat(50_000))
  expect(page.unstored()).toBe(true)
  expect(copies().sort()).toEqual(before.sort())
  page.set("k", draft("short"))
  page.flush()
  expect(page.unstored()).toBe(false)
})

test("with room, no older copy goes", () => {
  expect(killed(20, 1_000_000).copies().length).toBe(20)
})
