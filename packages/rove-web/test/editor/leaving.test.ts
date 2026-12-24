import { expect, test } from "bun:test"
import { keepOnLeaving } from "../../src/editor/drafts/leaving.ts"
import { TextDoc } from "../../src/editor/text-doc.ts"
import { browser } from "../fixtures/draft-shelf.ts"
import { draft, storage } from "../fixtures/draft-storage.ts"
import { turn } from "../fixtures/text-doc.ts"

const TOO_LONG = "x".repeat(500)
const MILLION = "x".repeat(1024 * 1024)

function window(room = 200) {
  const { drafts: far, is, local, page, used, hold, letGo, texts } = browser(room)
  const tab = storage()
  const drafts = page(tab)
  const target = new EventTarget()
  const at = { hidden: false }
  keepOnLeaving(
    drafts,
    () => {},
    target,
    () => at.hidden,
  )
  const tell = (kind: string) => {
    const event = new Event(kind, { cancelable: true })
    target.dispatchEvent(event)
    return event.defaultPrevented
  }
  const kept = async (key: string) => {
    const next = page()
    await next.load(key)
    return next.take(key)?.text
  }
  const noRoomFor = async (key: string) => {
    is.full = true
    drafts.set(key, draft(TOO_LONG))
    drafts.flush()
    await turn()
    expect(drafts.unstored.get().has(key)).toBe(true)
  }
  return { far, local, is, used, hold, letGo, texts, tab, page, drafts, at, tell, kept, noRoomFor }
}

test.each(["pagehide", "visibilitychange"])(
  "text with no room is written once more when the page goes (%s)",
  async (kind) => {
    const { is, at, tell, kept, noRoomFor } = window()
    await noRoomFor("big")
    expect(tell("beforeunload")).toBe(true)
    is.full = false
    expect(await kept("big")).toBeUndefined()
    at.hidden = true
    tell(kind)
    await turn()
    expect(await kept("big")).toBe(TOO_LONG)
  },
)

test("a letter just typed in one file is kept while another file has no room, whether the page goes or stays", async () => {
  for (const goes of [true, false]) {
    const { drafts, tell, kept, noRoomFor } = window()
    await noRoomFor("big")
    drafts.set("other", draft("just typed"))
    expect(tell("beforeunload")).toBe(true)
    if (goes) tell("pagehide")
    for (const late = Date.now() + 3000; !goes && !(await kept("other")) && Date.now() < late; ) await Bun.sleep(20)
    expect(await kept("other")).toBe("just typed")
  }
})

test("with room for everything, leaving stores the last letters and asks nothing", async () => {
  const { drafts, tell, kept } = window()
  expect(tell("beforeunload")).toBe(false)
  drafts.set("k", draft("just typed"))
  expect(tell("beforeunload")).toBe(false)
  expect(await kept("k")).toBe("just typed")
})

test("a long text with no room in the small storage is asked about before anything is written, and is there whether the page stays or goes", async () => {
  for (const goes of [true, false]) {
    const { far, local, drafts, tell, kept } = window(MILLION.length)
    drafts.set("k", draft(`${MILLION} typed`))
    const items = local.length
    expect(tell("beforeunload")).toBe(true)
    await Promise.resolve()
    expect([local.length, far.size]).toEqual([items, 0])
    if (goes) tell("pagehide")
    await turn()
    await turn()
    expect(await kept("k")).toBe(`${MILLION} typed`)
    if (!goes) expect(tell("beforeunload")).toBe(false)
  }
})

test("a long text still being stored is asked about, and several short ones that are long together", async () => {
  const { local, drafts, tell } = window(2_600_000)
  local.setItem("something else", "x".repeat(1_600_000))
  drafts.set("k", draft(`${MILLION} typed`))
  drafts.flush()
  expect(tell("beforeunload")).toBe(true)
  await turn()
  expect(tell("beforeunload")).toBe(false)
  for (const key of ["a", "b", "c"]) drafts.set(key, draft(MILLION.slice(0, 400_000)))
  expect(tell("beforeunload")).toBe(true)
})

test("a long text changed back to what the file holds is not asked about", async () => {
  const { drafts, tell } = window(MILLION.length)
  const doc = new TextDoc(
    { key: "k", name: "k", read: async () => ({ text: MILLION, rev: "1" }), write: () => new Promise(() => {}) },
    drafts,
  )
  await doc.refresh()
  doc.edit(`${MILLION}!`)
  expect(tell("beforeunload")).toBe(true)
  doc.edit(MILLION)
  expect(tell("beforeunload")).toBe(false)
})

test("the write that follows the answer goes to the long storage only, and starts before the page goes", async () => {
  const { far, local, drafts, tell } = window(MILLION.length)
  drafts.set("k", draft(`${MILLION} typed`))
  tell("beforeunload")
  await turn()
  expect(far.size).toBe(1)
  expect(Array.from({ length: local.length }, (_, i) => local.getItem(local.key(i) as string)).join()).not.toContain(
    "typed",
  )
})

const ROOMY = Number.POSITIVE_INFINITY
const typed = (word: string) => `${MILLION} ${word}`
const task = () => new Promise((done) => setTimeout(done, 5))

test("a long text the small storage takes is whole when the page goes, unasked, though the long one never finishes", async () => {
  for (const kinds of [["beforeunload", "pagehide"], ["pagehide"]]) {
    const { drafts, hold, tell, kept } = window(ROOMY)
    hold()
    drafts.set("k", draft(typed("one")))
    drafts.flush()
    drafts.set("k", draft(typed("two")))
    for (const kind of kinds) {
      expect(tell(kind)).toBe(false)
      await task()
    }
    expect(await kept("k")).toBe(typed("two"))
  }
})

test.each(["small storage first", "long storage first", "long storage after the page is open again"])(
  "of the copies written on leaving the newest is opened: %s",
  async (order) => {
    const { is, drafts, hold, letGo, tell, kept } = window(ROOMY)
    is.unstoppable = true
    if (order !== "long storage first") hold()
    drafts.set("k", draft(typed("old")))
    drafts.flush()
    if (order === "long storage first") await task()
    drafts.set("k", draft(typed("new")))
    tell("beforeunload")
    tell("pagehide")
    if (order === "small storage first") letGo()
    await task()
    expect(await kept("k")).toBe(typed("new"))
    letGo()
    await task()
    expect(await kept("k")).toBe(typed("new"))
  },
)

test("the page answers from the size alone, and writes only when it goes", async () => {
  const { local, drafts, hold, tell, kept } = window(2_600_000)
  hold()
  drafts.set("k", { ...draft(typed("one")), sent: typed("on its way") })
  drafts.flush()
  drafts.set("k", { ...draft(typed("two")), sent: typed("on its way") })
  const stringify = JSON.stringify
  let made = 0
  JSON.stringify = ((value: unknown) => {
    made++
    return stringify(value)
  }) as typeof stringify
  const items = local.length
  try {
    expect(tell("beforeunload")).toBe(false)
  } finally {
    JSON.stringify = stringify
  }
  expect([made, local.length]).toEqual([0, items])
  tell("pagehide")
  expect(await kept("k")).toBe(typed("two"))
})

test.each([
  ["too long for it", "x".repeat(2_600_000), false],
  ["too long once written down", "\n".repeat(1_300_000), false],
  ["with a storage that takes nothing", MILLION, true],
])("a text %s is asked about", async (_, text, refuses) => {
  const { local, drafts, tell } = window(ROOMY)
  drafts.set("k", draft(text))
  drafts.flush()
  await task()
  if (refuses)
    local.setItem = () => {
      throw new Error("QuotaExceededError")
    }
  drafts.set("k", draft(`${text}!`))
  expect(tell("beforeunload")).toBe(true)
})

test("when the small storage refuses the newest text, the one it holds stays and the page asks", async () => {
  const { used, local, drafts, hold, letGo, tell, kept } = window(ROOMY)
  drafts.set("k", draft("short"))
  drafts.set("other", draft("another file"))
  drafts.flush()
  used.room = MILLION.length
  const items = Array.from({ length: local.length }, (_, i) => local.getItem(local.key(i) as string))
  hold()
  drafts.set("k", draft(typed("late")))
  expect(tell("beforeunload")).toBe(true)
  await task()
  tell("pagehide")
  expect(Array.from({ length: local.length }, (_, i) => local.getItem(local.key(i) as string))).toEqual(items)
  expect(await kept("k")).toBe("short")
  letGo()
  await task()
  expect(await kept("k")).toBe(typed("late"))
  expect(await kept("other")).toBe("another file")
})

test("text saved after it was opened again leaves no copy in either storage", async () => {
  for (const sameTab of [true, false]) {
    const { far, is, drafts, hold, letGo, tell, tab, page, kept } = window(ROOMY)
    is.unstoppable = true
    drafts.set("k", draft(typed("one")))
    drafts.flush()
    await task()
    hold()
    drafts.set("k", draft(typed("two")))
    drafts.flush()
    drafts.set("k", draft(typed("three")))
    tell("beforeunload")
    tell("pagehide")
    letGo()
    await task()
    const name = "rove.web.textWindow"
    tab.setItem(name, JSON.stringify({ ...JSON.parse(tab.getItem(name) ?? ""), left: true }))
    const next = page(sameTab ? tab : undefined)
    await next.load("k")
    expect(next.take("k")?.text).toBe(typed("three"))
    next.delete("k")
    await task()
    if (sameTab) expect(far.size).toBe(0)
    expect(await kept("k")).toBeUndefined()
  }
})

test("a long text left while its save is on the way is whole, though both copies do not fit", async () => {
  const { drafts, tell, kept } = window(MILLION.length * 1.5)
  drafts.set("k", { ...draft(typed("late")), sent: typed("on its way") })
  expect(tell("beforeunload")).toBe(true)
  tell("pagehide")
  expect(await kept("k")).toBe(typed("late"))
})

test("text typed over a draft that could not be read leaves that draft where it is, and it is opened later", async () => {
  for (const [sameTab, ends] of [
    [true, "saved"],
    [false, "saved"],
    [true, "left"],
    [false, "left"],
  ] as const) {
    const { is, drafts, tell, tab, page, texts, kept } = window()
    drafts.set("k", draft(TOO_LONG))
    drafts.flush()
    await task()
    tell("pagehide")
    is.silent = true
    const next = page(sameTab ? tab : undefined)
    const doc = new TextDoc(
      { key: "k", name: "k", read: async () => ({ text: "file", rev: "1" }), write: async () => ({ rev: "2" }) },
      next,
    )
    await doc.refresh()
    is.silent = false
    expect(doc.state.get().text).toBe("file")
    doc.edit(`file ${TOO_LONG.replaceAll("x", "y")}`)
    next.flush()
    await task()
    expect(texts()).toContain(TOO_LONG)
    if (ends === "saved") await doc.save()
    else next.leave("k")
    await task()
    expect(texts()).toContain(TOO_LONG)
    if (ends === "saved") expect(await kept("k")).toBe(TOO_LONG)
  }
}, 30_000)
