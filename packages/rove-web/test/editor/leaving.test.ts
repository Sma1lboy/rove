import { expect, test } from "bun:test"
import { keepOnLeaving } from "../../src/editor/drafts/leaving.ts"
import { browser } from "../fixtures/draft-shelf.ts"
import { draft, storage } from "../fixtures/draft-storage.ts"
import { turn } from "../fixtures/text-doc.ts"

const TOO_LONG = "x".repeat(500)

function window(room = 200) {
  const { is, page, used } = browser(room)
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
  return { is, used, drafts, at, tell, kept, noRoomFor }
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
