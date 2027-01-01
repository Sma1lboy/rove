import { afterEach, expect, setSystemTime, spyOn, test } from "bun:test"
import { TextDoc, type TextSource } from "../../src/editor/text-doc.ts"
import type { Drafts } from "../../src/editor/text-drafts.ts"
import { browser } from "../fixtures/draft-shelf.ts"
import { draft, storage } from "../fixtures/draft-storage.ts"
import { turn, until } from "../fixtures/text-doc.ts"

const long = (word: string) => word.padEnd(500, "x")
const isUnstored = (page: Drafts) => page.unstored.get().size > 0

afterEach(() => void setSystemTime())

async function keep(page: Drafts, text: string, key = "k") {
  page.set(key, draft(text))
  page.flush()
  await turn()
}

async function textIn(page: Drafts, key = "k") {
  const note = await page.load(key)
  return { text: page.take(key)?.text, note }
}

test("a text too long for the browser's small storage is there after a crash, in the same tab and in another", async () => {
  const { local, page } = browser()
  const tab = storage()
  const first = page(tab)
  await keep(first, long("one"))
  expect(isUnstored(first)).toBe(false)
  expect(Array.from({ length: local.length }, (_, i) => local.getItem(local.key(i) as string)).join()).not.toContain(
    "xxx",
  )
  const again = page(tab)
  expect(await textIn(again)).toEqual({ text: long("one"), note: undefined })
  expect(await textIn(page())).toEqual({ text: long("one"), note: undefined })
})

test("a text that grows and shrinks around the limit is read back as it was last", async () => {
  const { page } = browser(400)
  const tab = storage()
  let now = page(tab)
  for (let i = 0; i < 12; i++) {
    const text = i % 2 ? `short ${i}` : long(`${i}`)
    await keep(now, text)
    expect((await textIn(page())).text).toBe(text)
    if (i % 3 !== 2) continue
    now = page(tab)
    expect((await textIn(now)).text).toBe(text)
  }
})

test("a clock set back does not make an older text the newest", async () => {
  const { page } = browser(400)
  const one = page()
  await keep(one, long("one"))
  setSystemTime(new Date(Date.now() - 60 * 60 * 1000))
  await keep(one, "two")
  expect((await textIn(page())).text).toBe("two")
  await keep(one, long("three"))
  expect((await textIn(page())).text).toBe(long("three"))
})

test("a page that dies while it writes leaves the text before, whole", async () => {
  const { hold, page } = browser()
  const one = page()
  await keep(one, long("whole"))
  hold()
  await keep(one, long("half"))
  expect(await textIn(page())).toEqual({ text: long("whole"), note: undefined })
})

test("a short text that outgrows the small storage is still there while the long one is being written", async () => {
  const { hold, page } = browser(400)
  const one = page()
  await keep(one, "short")
  hold()
  await keep(one, long("long"))
  expect((await textIn(page())).text).toBe("short")
})

test("a long write that ends late does not come back over a shorter text typed since", async () => {
  const { hold, letGo, page } = browser(400)
  const one = page()
  await keep(one, long("one"))
  hold()
  await keep(one, long("late"))
  await keep(one, "short")
  letGo()
  await turn()
  expect((await textIn(page())).text).toBe("short")
})

test("when the newest text cannot be read, the one before it is opened and that is said", async () => {
  const { drafts, page, texts, unreadable } = browser()
  const one = page()
  await keep(one, long("one"))
  await keep(one, long("two"))
  expect(texts()).toEqual([long("one"), long("two")])
  unreadable.add(Math.max(...([...drafts.values()][0]?.keys() ?? [])))
  const next = page()
  expect(await textIn(next)).toEqual({ text: long("one"), note: "older" })
})

test("a text that cannot be read at all is said, and stays", async () => {
  const { drafts, page, texts, unreadable } = browser()
  await keep(page(), long("one"))
  for (const at of [...drafts.values()][0]?.keys() ?? []) unreadable.add(at)
  const next = page()
  expect(await textIn(next)).toEqual({ text: undefined, note: "unread" })
  next.delete("k")
  await turn()
  expect(texts()).toEqual([long("one")])
})

test.each(["full", "dead"] as const)(
  "a text the long storage does not take either (%s) is not called stored, until it is",
  async (why) => {
    const { is, page } = browser()
    const one = page()
    is[why] = true
    await keep(one, long("one"))
    expect(isUnstored(one)).toBe(true)
    expect(one.atRisk()).toBe(true)
    is[why] = false
    one.flush()
    await turn()
    expect(isUnstored(one)).toBe(false)
    expect((await textIn(page())).text).toBe(long("one"))
  },
)

test("a text over a million characters goes to the small storage at once when the page is left, and whenever the long one fails", async () => {
  const { is, local, page, texts } = browser(Number.POSITIVE_INFINITY)
  const text = "x".repeat(1024 * 1024 + 1)
  const here = () =>
    Array.from({ length: local.length }, (_, i) => local.getItem(local.key(i) as string)).some((one) =>
      one?.includes(text),
    )
  const typing = page()
  await keep(typing, text)
  expect([texts().length, here()]).toEqual([1, false])
  typing.set("k", draft(`${text}!`))
  typing.flush(true)
  expect(here()).toBe(true)
  expect((await textIn(page())).text).toBe(`${text}!`)
  is.dead = true
  const alone = page()
  await keep(alone, text, "other")
  expect(isUnstored(alone)).toBe(false)
  expect((await textIn(page(), "other")).text).toBe(text)
})

const MILLION = "x".repeat(1024 * 1024)
const over = (word: string) => `${MILLION} ${word}`

test("a long text that is stored is not at risk while only what is known about the disk is stored again", async () => {
  const { hold, page } = browser()
  const one = page()
  await keep(one, over("typed"))
  one.set("k", { ...draft(over("typed")), base: "a later save" })
  expect(one.atRisk()).toBe(false)
  hold()
  one.flush(true)
  expect(one.atRisk()).toBe(false)
  expect((await textIn(page())).text).toBe(over("typed"))
  one.set("k", draft(over("typed on")))
  expect(one.atRisk()).toBe(true)
  one.flush(true)
  expect(one.atRisk()).toBe(true)
})

test("of a copy in each storage the newer one is opened, whichever storage has it, in the same tab and in another", async () => {
  const { drafts, local, page } = browser(Number.POSITIVE_INFINITY)
  const tab = storage()
  let slot = ""
  const small = () => JSON.parse(local.getItem(slot) ?? "null")
  const far = () => Math.max(...(drafts.get(slot)?.keys() ?? []))
  const one = page(tab)
  await keep(one, over("typed"))
  one.set("k", draft(over("left")))
  one.flush(true)
  slot = Array.from({ length: local.length }, (_, n) => local.key(n) as string).find((key) => key.endsWith(" k")) ?? ""
  await turn()
  expect(small().at).toBeGreaterThan(far())
  expect((await textIn(page())).text).toBe(over("left"))
  const kept = local.getItem(slot) as string
  await keep(one, over("typed on"))
  local.setItem(slot, kept)
  expect(small().at).toBeLessThan(far())
  expect((await textIn(page())).text).toBe(over("typed on"))
  expect((await textIn(page(tab))).text).toBe(over("typed on"))
})

test.each([false, true])(
  "when the small storage refuses the text on leaving, the long one still has it (refusing too: %s)",
  async (full) => {
    const { is, page, used } = browser(Number.POSITIVE_INFINITY)
    const tab = storage()
    const one = page(tab)
    await keep(one, over("typed"))
    used.room = 0
    is.full = full
    one.set("k", draft(over("left")))
    one.flush(true)
    await turn()
    is.full = false
    const want = { text: over(full ? "typed" : "left"), note: undefined }
    expect(await textIn(page())).toEqual(want)
    expect(await textIn(page(tab))).toEqual(want)
  },
)

test("a text cut below a million characters and grown again never opens as an older one", async () => {
  const { page } = browser(Number.POSITIVE_INFINITY)
  const tab = storage()
  let now = page(tab)
  for (let i = 0; i < 9; i++) {
    const text = i % 2 ? `cut ${i}` : over(`${i}`)
    now.set("k", draft(text))
    now.flush(i % 3 === 1)
    await turn()
    expect((await textIn(page())).text).toBe(text)
    if (i % 3 !== 2) continue
    now = page(tab)
    expect((await textIn(now)).text).toBe(text)
  }
})

test("a text cut shorter while the write before it goes through unnoticed does not get the old end back", async () => {
  const { is, page } = browser()
  is.unstoppable = true
  const one = page()
  await keep(one, long("one"))
  one.set("k", draft(`${long("two")} and an end`))
  one.flush()
  one.set("k", draft(long("two")))
  one.flush(true)
  await turn()
  expect((await textIn(page())).text).toBe(long("two"))
})

test("a renamed long text that the small storage takes instead leaves nothing under its old name", async () => {
  const { is, page, used } = browser()
  await keep(page(), long("one"), "from")
  const next = page()
  await textIn(next, "from")
  is.full = true
  next.move("from", "to")
  used.room = 5000
  await turn()
  await turn()
  is.full = false
  expect((await textIn(page(), "to")).text).toBe(long("one"))
  expect((await textIn(page(), "from")).text).toBeUndefined()
})

test("with the long storage gone, a text that had no room is stored once there is some", async () => {
  const { is, page, used } = browser()
  is.dead = true
  const one = page()
  await keep(one, long("one"))
  expect(isUnstored(one)).toBe(true)
  used.room = 2000
  one.flush()
  await turn()
  expect(isUnstored(one)).toBe(false)
  expect((await textIn(page())).text).toBe(long("one"))
})

test("a long storage that does not answer is not waited for, and its texts are kept", async () => {
  const { is, page, texts } = browser()
  await keep(page(), long("one"))
  is.silent = true
  const next = page()
  const waits: (number | undefined)[] = []
  const wait = setTimeout
  const timers = spyOn(globalThis, "setTimeout").mockImplementation(((done: () => void, ms?: number) => {
    waits.push(ms)
    return wait(done)
  }) as typeof setTimeout)
  const opened = await textIn(next).finally(() => timers.mockRestore())
  expect(opened).toEqual({ text: undefined, note: "unchecked" })
  expect(waits.reduce<number>((sum, ms) => sum + (ms ?? 0), 0)).toBeLessThan(4000)
  next.set("k", draft(long("two")))
  next.flush()
  await until(() => isUnstored(next))
  next.delete("k")
  is.silent = false
  await turn()
  expect(texts()).toContain(long("one"))
}, 10_000)

test("text saved in one tab does not come back, and a long text of another open tab stays with it", async () => {
  const { page } = browser()
  const tab = storage()
  const a = page(tab)
  await keep(a, long("a"))
  const b = page()
  expect((await textIn(b)).text).toBe(long("a"))
  b.delete("k")
  await turn()
  expect(await textIn(page())).toEqual({ text: undefined, note: undefined })
  await a.look()
  expect(a.take("k")).toMatchObject({ text: long("a"), held: true })
  await keep(a, long("a typed on"))
  expect((await textIn(page())).text).toBe(long("a typed on"))
})

test("two open tabs never replace each other's long text", async () => {
  const { page, texts } = browser()
  const [a, b] = [page(), page()]
  await keep(a, long("a"))
  await keep(b, long("b"))
  await keep(a, long("a2"))
  expect(texts()).toEqual(expect.arrayContaining([long("a2"), long("b")]))
})

test("a small draft of the version before is read, also once it has grown long", async () => {
  const { local, page } = browser(400)
  local.setItem(
    "rove.web.textDraft old k",
    JSON.stringify({ text: "from before", base: "1", held: false, at: 1798000000000, over: [] }),
  )
  const one = page()
  expect((await textIn(one)).text).toBe("from before")
  await keep(one, long("from before and on"))
  expect((await textIn(page())).text).toBe(long("from before and on"))
})

test.each([
  ["cut short", "8 days", [long("old"), "newer"]],
  ["cut short", "no room", [long("old"), "newer"]],
  ["grown long", "8 days", ["old", long("newer")]],
  ["grown long", "no room", ["old", long("newer")]],
  ["grown long", "no room for the mark", ["old", long("newer")]],
])("the older copy of a text that was %s and then handled does not come back (%s)", async (_, after, texts) => {
  const { is, page, used } = browser(400)
  const one = page()
  for (const text of texts) await keep(one, text)
  const other = page()
  expect((await textIn(other)).text).toBe(texts[1])
  if (after === "no room for the mark") used.room = 0
  other.delete("k")
  await turn()
  if (after === "no room") {
    used.room = 0
    is.full = true
    await keep(page(), "z", "z")
    is.full = false
  }
  for (const days of after === "8 days" ? [8, 9] : [0, 0]) {
    setSystemTime(new Date(Date.now() + days * 24 * 60 * 60 * 1000))
    const next = page()
    expect((await textIn(next)).text).toBeUndefined()
    expect(next.has("k")).toBe(false)
    await turn()
  }
})

test("a long text left alone goes after 30 days, one that was handled after 7, and none before", async () => {
  const { page, texts } = browser()
  await keep(page(), long("left"), "left")
  await keep(page(), long("handled"), "handled")
  const other = page()
  await textIn(other, "handled")
  other.delete("handled")
  await turn()
  const after = async (days: number) => {
    setSystemTime(new Date(start + days * 24 * 60 * 60 * 1000))
    await page().look()
    await turn()
    return texts()
  }
  const start = Date.now()
  expect(await after(6)).toHaveLength(2)
  expect(await after(8)).toEqual([long("left")])
  expect(await after(29)).toEqual([long("left")])
  expect(await after(31)).toEqual([])
})

test("a renamed long text is stored under its new name before the old one goes", async () => {
  const { hold, letGo, page, texts } = browser()
  await keep(page(), long("one"), "from")
  const next = page()
  await next.look()
  hold()
  next.move("from", "to")
  await until(() => next.has("to"))
  await turn()
  expect(texts()).toEqual([long("one")])
  letGo()
  await turn()
  await turn()
  const last = page()
  expect((await textIn(last, "to")).text).toBe(long("one"))
  expect((await textIn(last, "from")).text).toBeUndefined()
})

function sourceOf(disk: { text: string }): TextSource {
  return {
    key: "k",
    name: "k.md",
    read: async (known) => (known === `rev:${disk.text}` ? "unchanged" : { text: disk.text, rev: `rev:${disk.text}` }),
    write: async (text, base) => {
      if (base !== `rev:${disk.text}`) return { conflict: { text: disk.text, rev: `rev:${disk.text}` } }
      disk.text = text
      return { rev: `rev:${text}` }
    },
  }
}

async function open(source: TextSource, drafts: Drafts) {
  const notes: string[] = []
  const doc = new TextDoc(source, drafts, undefined, undefined, (note) => notes.push(note))
  const close = doc.open()
  await until(() => doc.state.get().phase === "ready")
  return { doc, close, notes, now: () => doc.state.get() }
}

test("with no room to note that a text was handled, an old one asks instead of being saved over the same old file", async () => {
  const { is, page, used } = browser()
  const disk = { text: "one" }
  const left = page()
  left.set("k", { ...draft(long("mine")), base: "rev:one" })
  left.flush()
  await turn()
  is.full = true
  used.room = 0
  const saved = page()
  expect((await textIn(saved)).text).toBe(long("mine"))
  saved.delete("k")
  await turn()
  const { doc, now, close } = await open(sourceOf(disk), page())
  await doc.save()
  expect(disk.text).toBe("one")
  expect(now()).toMatchObject({ text: long("mine"), conflict: { disk: { text: "one" } } })
  await doc.refresh()
  await doc.save()
  expect(disk.text).toBe("one")
  expect(now().conflict).toBeDefined()
  expect((await textIn(page())).text).toBe(long("mine"))
  await doc.overwrite()
  expect(disk.text).toBe(long("mine"))
  close()
})

test("a saved text whose removal failed does not come back in its own tab, not even over the same old file", async () => {
  const { is, page } = browser()
  const disk = { text: "one" }
  const tab = storage()
  const left = page(tab)
  left.set("k", { ...draft(long("mine")), base: "rev:one" })
  left.flush()
  await turn()
  is.dead = true
  left.delete("k")
  await turn()
  is.dead = false
  const { doc, now, close } = await open(sourceOf(disk), page(tab))
  await doc.save()
  expect(now().text).toBe("one")
  expect(disk.text).toBe("one")
  close()
})

test("a short text handled while everything was full is not saved by itself once there is room again", async () => {
  const { is, page, used } = browser(400)
  const disk = { text: "one" }
  const left = page()
  left.set("k", { ...draft("mine"), base: "rev:one" })
  left.flush()
  is.full = true
  used.room = 0
  const saved = page()
  expect((await textIn(saved)).text).toBe("mine")
  saved.delete("k")
  await turn()
  is.full = false
  used.room = 400
  const { doc, now, close } = await open(sourceOf(disk), page())
  await doc.save()
  expect(disk.text).toBe("one")
  expect(now().text).toBe("mine")
  close()
})

test("the editor opens the file when the long storage never answers, and says that text is missing", async () => {
  const { is, page } = browser()
  await keep(page(), long("mine"))
  is.silent = true
  const { now, notes, close } = await open(sourceOf({ text: "one" }), page())
  expect(now().text).toBe("one")
  expect(notes).toEqual(["unchecked"])
  close()
}, 10_000)

test("a long text left by a reload or a crash is saved by itself when the file is as it was", async () => {
  for (const same of [true, false]) {
    const { page } = browser()
    const disk = { text: "one" }
    const tab = storage()
    const left = page(tab)
    left.set("k", { ...draft(long("mine")), base: "rev:one" })
    left.flush(true)
    await turn()
    const { doc, close, now } = await open(sourceOf(disk), page(same ? tab : storage()))
    await doc.save()
    expect(disk.text).toBe(long("mine"))
    expect(now()).toMatchObject({ held: false, conflict: undefined })
    close()
  }
})
