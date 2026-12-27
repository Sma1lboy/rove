import { expect, test } from "bun:test"
import { windowDrafts } from "../src/editor/drafts/window-drafts.ts"
import { isSent } from "../src/editor/sent-text.ts"
import { textDrafts } from "../src/editor/text-drafts.ts"
import { draft, storage, windows } from "./fixtures/draft-storage.ts"

test("with room for one text only, what was typed is kept rather than what was sent", () => {
  const small = storage(400)
  const page = windowDrafts(storage(), small).drafts
  page.set("k", { text: "a".repeat(150), sent: "b".repeat(150), base: "1", held: false })
  page.flush()
  expect(page.unstored.get().size).toBe(0)
  const back = windowDrafts(storage(), small).drafts.take("k")
  expect(back).toMatchObject({ text: "a".repeat(150), base: "1" })
  expect(isSent("b".repeat(150), back?.sent)).toBe(true)
  expect(isSent("c".repeat(150), back?.sent)).toBe(false)
})

test("a draft the browser has no room for is known", () => {
  const drafts = textDrafts(storage(10), "one")
  drafts.set("k", { text: "far too long", base: null, held: false })
  drafts.flush()
  expect(drafts.unstored.get().size > 0).toBe(true)
  drafts.delete("k")
  expect(drafts.unstored.get().size > 0).toBe(false)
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
  expect(drafts.unstored.get().size > 0).toBe(true)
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
  const newer = { ...draft("newer"), held: "restored" as const }
  expect(load(storage()).take("k")).toEqual(newer)
  Date.now = () => now() + 8 * 24 * 60 * 60 * 1000
  expect(load(storage()).take("k")).toEqual(newer)
  Date.now = now
  const { full, fill } = limited(shared)
  fill()
  const other = windowDrafts(storage(), full).drafts
  other.set("other", draft("no room"))
  other.flush()
  expect(other.unstored.get().size > 0).toBe(true)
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
  expect(other.unstored.get().size > 0).toBe(false)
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
      expect(page.drafts.unstored.get().size > 0).toBe(false)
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
  expect(next.unstored.get().size > 0).toBe(false)
  expect(load(tab).take("k")?.text).toBe("tab")
  next.set("more", draft("three"))
  next.flush()
  expect(next.unstored.get().size > 0).toBe(false)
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
