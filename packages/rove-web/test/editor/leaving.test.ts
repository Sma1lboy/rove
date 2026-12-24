import { expect, test } from "bun:test"
import { keepOnLeaving } from "../../src/editor/drafts/leaving.ts"
import { TextDoc } from "../../src/editor/text-doc.ts"
import { browser } from "../fixtures/draft-shelf.ts"
import { draft, storage } from "../fixtures/draft-storage.ts"
import { turn } from "../fixtures/text-doc.ts"

const TOO_LONG = "x".repeat(500)
const MILLION = "x".repeat(1024 * 1024)

function window(room = 200) {
  const { drafts: far, is, local, page, used } = browser(room)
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
  return { far, local, is, used, drafts, at, tell, kept, noRoomFor }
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

test("a long text not stored yet is asked about before anything is written, and is there whether the page stays or goes", async () => {
  for (const goes of [true, false]) {
    const { far, local, drafts, tell, kept } = window(Number.POSITIVE_INFINITY)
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
  const { drafts, tell } = window(Number.POSITIVE_INFINITY)
  drafts.set("k", draft(`${MILLION} typed`))
  drafts.flush()
  expect(tell("beforeunload")).toBe(true)
  await turn()
  expect(tell("beforeunload")).toBe(false)
  for (const key of ["a", "b", "c"]) drafts.set(key, draft(MILLION.slice(0, 400_000)))
  expect(tell("beforeunload")).toBe(true)
})

test("a long text changed back to what the file holds is not asked about", async () => {
  const { drafts, tell } = window(Number.POSITIVE_INFINITY)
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
  const { far, local, drafts, tell } = window(Number.POSITIVE_INFINITY)
  drafts.set("k", draft(`${MILLION} typed`))
  tell("beforeunload")
  await turn()
  expect(far.size).toBe(1)
  expect(Array.from({ length: local.length }, (_, i) => local.getItem(local.key(i) as string)).join()).not.toContain(
    "typed",
  )
})
