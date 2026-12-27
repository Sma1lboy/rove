import { expect, spyOn, test } from "bun:test"
import {
  type LastWords,
  MOST_MS,
  changeOf,
  forgetLastWords,
  isIn,
  putBack,
} from "../../src/editor/drafts/last-words.ts"
import { keepOnLeaving } from "../../src/editor/drafts/leaving.ts"
import { PATIENCE_MS } from "../../src/editor/drafts/long-drafts.ts"
import type { Draft, DraftStorage, Drafts } from "../../src/editor/text-drafts.ts"
import { browser } from "../fixtures/draft-shelf.ts"
import { storage } from "../fixtures/draft-storage.ts"
import { setup, turn, until } from "../fixtures/text-doc.ts"

const LONG = "第 1 行\r\n".repeat(200_000)
const ROOM = 200_000
const disk = (text = LONG, rev = "r1") => ({ text, rev })
const typed = (text: string, base = "r1"): Draft => ({ text, base, held: false })
const records = (of: DraftStorage) =>
  Array.from({ length: of.length }, (_, i) => of.key(i) as string).filter((name) =>
    name.startsWith("rove.web.textLast "),
  )

function computer(room = ROOM) {
  const all = browser(room)
  const type = (page: Drafts, text: string, base = disk()) => page.set("k", typed(text, base.rev), base.text)
  const cutOff = async (page: Drafts) => {
    all.is.full = true
    page.leaving(true)
    page.flush(true)
    await turn()
    all.is.full = false
  }
  const next = async (on: ReturnType<typeof disk> | null = disk()) => {
    const page = all.page()
    const note = await page.load("k")
    return { page, note, text: page.take("k", on)?.text, missed: page.missed("k").map(({ words }) => words) }
  }
  return { ...all, type, cutOff, next }
}

function numbers(seed: number) {
  let state = seed
  return (below: number) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff
    return Math.floor((state / 0x80000000) * below)
  }
}

test("any edits put back give the text as it was, letter for letter, and never cut a character in half", () => {
  const some = ["a", "字", "😀", "😁", "👨‍👩‍👧", "\r\n", "\n", "\r", "", "行 1\r\n", "😀".repeat(40_000)]
  const whole = (text: string) => !/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/.test(text)
  const pick = numbers(7)
  for (let round = 0; round < 400; round++) {
    const chars = Array.from({ length: pick(90_000) }, () => some[pick(10)] as string)
    const before = chars.join("")
    const from = pick(chars.length + 1)
    for (let edits = pick(4); edits >= 0; edits--)
      chars.splice(Math.min(chars.length, from + pick(30)), pick(3), some[pick(some.length)] as string)
    const now = chars.join("")
    const change = changeOf(before, now, Number.POSITIVE_INFINITY)
    if (!change) throw new Error("gave up")
    expect(before.slice(0, change.from) + change.words + before.slice(change.from + change.cut) === now).toBe(true)
    expect(whole(change.words)).toBe(true)
  }
}, 60_000)

test("a comparison that takes too long is given up", () => {
  expect(changeOf(LONG, `${LONG}x`, -1)).toBeUndefined()
})

test("words are put back only over the very same file", async () => {
  const { local, page, type, cutOff } = computer()
  const one = page()
  type(one, `${LONG}late`)
  await cutOff(one)
  const last = JSON.parse(local.getItem(records(local)[0] as string) as string) as LastWords
  expect(putBack(last, disk())).toBe(`${LONG}late`)
  expect(putBack(last, disk(LONG, "r2"))).toBeUndefined()
  expect(putBack(last, disk(`${LONG}x`))).toBeUndefined()
  expect(putBack({ ...last, sum: last.sum + 1 }, disk())).toBeUndefined()
  expect(putBack({ ...last, chars: last.chars + 1 }, disk())).toBeUndefined()
  expect(putBack(last, { ...disk(), encoding: "gb18030" })).toBeUndefined()
  expect(putBack(last, { ...disk(), readOnly: "large" as never })).toBeUndefined()
  expect(isIn(last, `${LONG}late`)).toBe(true)
  expect(isIn(last, `${LONG}lame`)).toBe(false)
  expect(isIn(last, `${LONG}late!`)).toBe(false)
})

test("words typed right before the page is cut off come back, and are let go once stored", async () => {
  const { page, type, cutOff, next, local, texts } = computer()
  const one = page()
  type(one, `${LONG}late😀`)
  await cutOff(one)
  const two = await next()
  expect([two.text === `${LONG}late😀`, two.note, two.missed]).toEqual([true, undefined, []])
  expect(records(local)).toHaveLength(1)
  two.page.flush()
  await turn()
  expect(texts().includes(`${LONG}late😀`)).toBe(true)
  expect(records(local)).toEqual([])
})

test("they come back whole over an older stored draft, in the window after it as well", async () => {
  const { page, type, cutOff, next, texts } = computer()
  const one = page()
  type(one, `early ${LONG}`)
  one.flush()
  await turn()
  type(one, `early late ${LONG}`)
  await cutOff(one)
  const before = texts()
  const two = await next()
  expect(two.text === `early late ${LONG}`).toBe(true)
  expect(texts()).toEqual(before)
  type(two.page, `early late later ${LONG}`)
  await cutOff(two.page)
  const three = await next()
  expect([three.text === `early late later ${LONG}`, three.missed]).toEqual([true, []])
})

test("a window that went on from another's stored draft gives all of both", async () => {
  const { page, type, cutOff, next } = computer()
  const one = page()
  type(one, `early ${LONG}`)
  one.flush()
  await turn()
  const two = await next()
  type(two.page, `early late ${LONG}`)
  await cutOff(two.page)
  const three = await next()
  expect([three.text === `early late ${LONG}`, three.missed]).toEqual([true, []])
})

test("words a later stored draft already holds are let go without a word", async () => {
  const { page, type, next, local } = computer()
  const one = page()
  type(one, `${LONG}late`)
  one.leaving(true)
  one.flush(true)
  expect(records(local)).toHaveLength(1)
  await turn()
  expect(records(local)).toEqual([])
  const two = await next()
  expect([two.text === `${LONG}late`, two.missed]).toEqual([true, []])
})

test("words the stored draft already holds are not told about when the file moved on", async () => {
  const { page, type, next, local, texts, hold, letGo } = computer()
  const one = page()
  hold()
  type(one, `${LONG}late`)
  one.flush()
  await turn()
  one.leaving(true)
  one.flush()
  expect(records(local)).toHaveLength(1)
  const [name = ""] = records(local)
  const record = local.getItem(name) as string
  letGo()
  await turn()
  expect(texts()).toHaveLength(1)
  local.setItem(name, record)
  const seen = await next(disk(`theirs ${LONG}`, "r2"))
  expect([seen.text === `${LONG}late`, seen.missed]).toEqual([true, []])
})

test("signed out, a page that leaves keeps no words", () => {
  const { page, type, local } = computer()
  const one = page()
  const target = new EventTarget()
  keepOnLeaving(
    one,
    () => {},
    target,
    () => false,
    () => true,
  )
  type(one, `${LONG}late`)
  target.dispatchEvent(new Event("pagehide"))
  expect(records(local)).toEqual([])
})

test("two windows on one file: neither's words go into the other's text, and none are dropped", async () => {
  const { page, type, cutOff, next } = computer()
  const [a, b] = [page(), page()]
  type(b, `b ${LONG}`)
  b.flush()
  await turn()
  type(a, `${LONG} from a`)
  await cutOff(a)
  const seen = await next()
  expect([seen.text === `b ${LONG}`, seen.missed]).toEqual([true, [" from a"]])
  seen.page.delete("k")
  const later = await next()
  expect(later.text === `${LONG} from a`).toBe(true)
})

test("two windows cut off one after the other: the newest comes back, the other is still told about", async () => {
  const { page, type, cutOff, next } = computer()
  const [a, b] = [page(), page()]
  type(a, `${LONG} from a`)
  type(b, `${LONG} from b`)
  await cutOff(a)
  await cutOff(b)
  const seen = await next()
  expect([seen.text === `${LONG} from b`, seen.missed]).toEqual([true, [" from a"]])
})

test("a file someone else changed keeps their text; the words are told about until let go", async () => {
  const { page, type, cutOff, next, local } = computer()
  const one = page()
  type(one, `${LONG}late`)
  await cutOff(one)
  const theirs = disk(`theirs ${LONG}`, "r2")
  for (let i = 0; i < 2; i++) {
    const seen = await next(theirs)
    seen.page.delete("k")
    expect([seen.text, seen.missed]).toEqual([undefined, ["late"]])
  }
  const seen = await next(theirs)
  seen.page.forgetMissed("k")
  expect(records(local)).toEqual([])
  expect((await next(theirs)).missed).toEqual([])
})

test("words that reached the disk after all are let go without a word", async () => {
  const { page, type, cutOff, next, local } = computer()
  const one = page()
  type(one, `${LONG}late`)
  await cutOff(one)
  const seen = await next(disk(`${LONG}late`, "r2"))
  expect([seen.text, seen.missed, records(local)]).toEqual([undefined, [], []])
})

test(
  "while the draft store does not answer the words are neither put back nor let go",
  async () => {
    const { page, type, cutOff, next, local, is } = computer()
    const one = page()
    type(one, `${LONG}late`)
    await cutOff(one)
    is.silent = true
    const silent = await next()
    expect([silent.text, silent.note, silent.missed]).toEqual([undefined, "unchecked", []])
    silent.page.delete("k")
    expect(records(local)).toHaveLength(1)
    is.silent = false
    expect((await next()).text === `${LONG}late`).toBe(true)
  },
  PATIENCE_MS + 5000,
)

test.each([
  ["full", 100],
  ["unable to keep anything", 0],
])("a browser that is %s leaves without an error, asks, and keeps nothing stale", async (_, room) => {
  const { page, type, cutOff, local, used } = computer()
  const one = page()
  type(one, `${LONG}late`)
  await cutOff(one)
  expect(records(local)).toHaveLength(1)
  used.room = room
  one.leaving(false)
  type(one, `${LONG}later than that`)
  await cutOff(one)
  expect([records(local), one.fitsHere(), one.atRisk()]).toEqual([[], false, true])
})

test("changes too far apart are not kept, and what was kept before goes too", async () => {
  const { page, type, cutOff, local } = computer()
  const one = page()
  type(one, `${LONG}late`)
  await cutOff(one)
  type(one, `early ${LONG}late`)
  await cutOff(one)
  expect(records(local)).toEqual([])
})

test("an unsaved text in conflict with the disk keeps no words", async () => {
  const { page, cutOff, local } = computer()
  const one = page()
  one.set("k", typed(`${LONG}late`))
  await cutOff(one)
  expect(records(local)).toEqual([])
})

test("words follow a renamed file", async () => {
  const { page, type, cutOff } = computer()
  const one = page()
  type(one, `${LONG}late`)
  await cutOff(one)
  const two = page()
  await two.look()
  two.move("k", "new")
  const three = page()
  await three.load("new")
  expect([three.has("k"), three.take("new", disk())?.text === `${LONG}late`]).toEqual([false, true])
})

test("signing out lets go of all words, and an older version does not take them for drafts", async () => {
  const { page, type, cutOff, local } = computer()
  const one = page()
  type(one, `${LONG}late`)
  await cutOff(one)
  const [name = ""] = records(local)
  expect(name.startsWith("rove.web.textDraft ") || name.startsWith("rove.web.textDone ")).toBe(false)
  forgetLastWords(null, local)
  expect(records(local)).toEqual([])
})

test("typed, asked, stayed, undone, saved: nothing comes back and nothing is told", async () => {
  const { file, open } = setup(LONG)
  const { local, page, is } = browser(ROOM)
  const target = new EventTarget()
  const drafts = page(storage())
  keepOnLeaving(
    drafts,
    () => {},
    target,
    () => false,
  )
  const one = await open(drafts)
  await until(() => one.now().phase === "ready")
  is.full = true
  one.doc.edit(`${LONG}late`)
  const leaving = new Event("beforeunload", { cancelable: true })
  target.dispatchEvent(leaving)
  expect(leaving.defaultPrevented).toBe(true)
  target.dispatchEvent(new Event("pagehide"))
  expect(records(local)).toHaveLength(1)
  target.dispatchEvent(new Event("pageshow"))
  is.full = false
  one.doc.edit(LONG)
  expect(records(local)).toEqual([])
  one.doc.edit(`${LONG}kept`)
  await one.doc.save()
  target.dispatchEvent(new Event("pagehide"))
  const next = page()
  const two = await open(next)
  await until(() => two.now().phase === "ready")
  expect([two.now().text === `${LONG}kept`, two.now().text === file.text, next.missed("k")]).toEqual([true, true, []])
})

test("put back words are saved like any edit, then let go", async () => {
  const { file, open } = setup(LONG)
  const { local, page, is } = browser(ROOM)
  const drafts = page()
  const one = await open(drafts)
  await until(() => one.now().phase === "ready")
  is.full = true
  one.doc.edit(`${LONG}late`)
  drafts.leaving(true)
  drafts.flush(true)
  await turn()
  is.full = false
  const two = await open(page())
  await until(() => two.now().phase === "ready")
  expect(two.now().text === `${LONG}late`).toBe(true)
  await two.doc.save()
  expect([file.text === `${LONG}late`, records(local)]).toEqual([true, []])
})

test("files closed together share one time limit, and the one typed in last goes first", async () => {
  const { page, cutOff, local } = computer()
  const one = page()
  for (const key of ["a", "b", "c", "a"]) one.set(key, typed(`${LONG}late ${key}`), LONG)
  let now = performance.now()
  const clock = spyOn(performance, "now").mockImplementation(() => {
    now += MOST_MS / 30
    return now
  })
  try {
    await cutOff(one)
  } finally {
    clock.mockRestore()
  }
  expect(records(local).map((name) => name.split(" ").at(-1))).toEqual(["a"])
})

test("put back in two tabs at once, the tab that saves second does not write over what the first went on to type", async () => {
  const { file, open } = setup(LONG)
  const { page, is } = browser(ROOM)
  const gone = page()
  const one = await open(gone)
  await until(() => one.now().phase === "ready")
  is.full = true
  one.doc.edit(`${LONG}late`)
  gone.leaving(true)
  gone.flush(true)
  await turn()
  is.full = false
  const [a, b] = [await open(page()), await open(page())]
  await until(() => a.now().phase === "ready" && b.now().phase === "ready")
  expect([a, b].map((tab) => tab.now().text === `${LONG}late`)).toEqual([true, true])
  await a.doc.save()
  a.doc.edit(`${LONG}late, and more`)
  await a.doc.save()
  await b.doc.save()
  expect(file.text === `${LONG}late, and more`).toBe(true)
  expect([b.now().conflict !== undefined, b.now().text === `${LONG}late`]).toEqual([true, true])
})

test("a page that came back from the background and was undone leaves nothing to put back", async () => {
  const { file, open } = setup(LONG)
  const { local, page, is } = browser(ROOM)
  const target = new EventTarget()
  const drafts = page(storage())
  keepOnLeaving(
    drafts,
    () => {},
    target,
    () => false,
  )
  const one = await open(drafts)
  await until(() => one.now().phase === "ready")
  is.full = true
  one.doc.edit(`${LONG}late`)
  target.dispatchEvent(new Event("pagehide"))
  await turn()
  expect(records(local)).toHaveLength(1)
  target.dispatchEvent(new Event("pageshow"))
  is.full = false
  one.doc.edit(LONG)
  target.dispatchEvent(new Event("pagehide"))
  await turn()
  const next = page()
  const two = await open(next)
  await until(() => two.now().phase === "ready")
  expect([two.now().text === LONG, file.writes, next.missed("k"), records(local)]).toEqual([true, [], [], []])
})

test("removing one computer lets go of its words and leaves another's", () => {
  const { page, local } = computer()
  const one = page()
  const of = (code: string) => ({ server: "https://relay.test", code })
  for (const code of ["A", "B"]) one.set(`${of(code).server} ${code} k`, typed(`${LONG}late ${code}`), LONG)
  one.leaving(true)
  one.flush(true)
  expect(records(local)).toHaveLength(2)
  forgetLastWords(of("A"), local)
  expect(records(local).map((name) => name.split(" ").slice(-2))).toEqual([["B", "k"]])
})

test("words nobody came back for are let go after 30 days, as drafts are", async () => {
  const { page, type, cutOff, next, local } = computer()
  const one = page()
  type(one, `${LONG}late`)
  await cutOff(one)
  const [name = ""] = records(local)
  const age = (days: number) => {
    const last = JSON.parse(local.getItem(name) ?? "") as LastWords
    local.setItem(name, JSON.stringify({ ...last, seen: Date.now() - days * 24 * 60 * 60_000 }))
  }
  age(29)
  page()
  expect(records(local)).toHaveLength(1)
  age(31)
  expect((await next()).text).toBeUndefined()
  expect(records(local)).toEqual([])
})
