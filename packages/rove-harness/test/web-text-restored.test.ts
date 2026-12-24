import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setImmediate as turn, setTimeout as sleep } from "node:timers/promises"
import { readTextFile, writeTextFile } from "@sma1lboy/rove-daemon/text-file.ts"
import { TextDoc, type TextSource, unsaved } from "rove-web/src/editor/text-doc.ts"
import { longDrafts } from "rove-web/src/editor/drafts/long-drafts.ts"
import { textDrafts } from "rove-web/src/editor/text-drafts.ts"
import { memoryShelf } from "rove-web/test/fixtures/draft-shelf.ts"
import { storage } from "rove-web/test/fixtures/draft-storage.ts"
import { afterEach, describe, expect, test, vi } from "vitest"

const NAME = "k.md"
const ends: (() => void)[] = []
afterEach(() => {
  for (const end of ends.splice(0)) end()
})

function browserOf(long: boolean) {
  const kept = storage(long ? 250 : undefined)
  const { shelf } = memoryShelf()
  return { kept, drafts: (window: string) => textDrafts(kept, window, {}, () => {}, longDrafts(shelf)) }
}

describe.each([
  ["short", (words: string) => words],
  ["too long for the small storage", (words: string) => words.padEnd(600, "-")],
] as const)("%s", (size, w) => {
const long = size !== "short"
const keepsBrowser = () => browserOf(long)

function realFile(text: string | null) {
  const dir = mkdtempSync(join(tmpdir(), "rove-restored-"))
  ends.push(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, NAME)
  const agent = (words: string) => writeFileSync(path, words)
  if (text !== null) agent(text)
  const at = { offline: false, beforeWrite: () => {} }
  const source: TextSource = {
    key: "k",
    name: NAME,
    read: async () => readTextFile(dir, NAME),
    write: async (words, base) => {
      at.beforeWrite()
      if (at.offline) throw new Error("offline")
      return writeTextFile(dir, NAME, words, base)
    },
  }
  const browser = keepsBrowser()
  const open = async (window: string, kept = browser) => {
    const drafts = kept.drafts(window)
    const doc = new TextDoc(source, drafts)
    ends.push(doc.open())
    await vi.waitFor(() => expect(doc.state.get().phase).toBe("ready"))
    return { doc, drafts, now: () => doc.state.get() }
  }
  const crash = async (words: string, kept = browser, window = "crashed") => {
    const drafts = kept.drafts(window)
    const doc = new TextDoc(source, drafts)
    await doc.refresh()
    doc.edit(words)
    drafts.flush()
    await turn()
    clearTimeout((doc as unknown as { timer: ReturnType<typeof setTimeout> }).timer)
    return { doc, drafts }
  }
  const onDisk = () => (existsSync(path) ? readFileSync(path, "utf8") : null)
  const keptText = async (kept = browser) => {
    const drafts = kept.drafts("later")
    await drafts.load("k")
    return drafts.take("k")?.text
  }
  return { at, agent, browser, crash, keptText, onDisk, open }
}

test("text a crashed page left is saved by itself when the file is as it was", async () => {
  const { crash, keptText, onDisk, open } = realFile("one")
  await crash(w("mine"))
  const { now } = await open("new")
  expect(now()).toMatchObject({ text: w("mine"), conflict: undefined })
  expect(onDisk()).toBe("one")
  await vi.waitFor(() => expect(onDisk()).toBe(w("mine")), 5000)
  await vi.waitFor(() => expect(unsaved(now())).toBe(false))
  expect(now().held).toBe(false)
  expect(await keptText()).toBeUndefined()
})

test("a file an agent changed since is not written, and both texts are still there", async () => {
  const { agent, crash, keptText, onDisk, open } = realFile("one")
  await crash(w("mine"))
  agent("theirs")
  const { doc, now } = await open("new")
  await doc.save()
  expect(onDisk()).toBe("theirs")
  expect(now()).toMatchObject({ text: w("mine"), conflict: { disk: { text: "theirs" } } })
  expect(await keptText()).toBe(w("mine"))
})

test("a change that lands between the comparison and the write is not replaced", async () => {
  const { agent, at, crash, keptText, onDisk, open } = realFile("one")
  await crash(w("mine"))
  const { doc, now } = await open("new")
  at.beforeWrite = () => agent("theirs")
  await doc.save()
  expect(onDisk()).toBe("theirs")
  expect(now()).toMatchObject({ text: w("mine"), conflict: { disk: { text: "theirs" } } })
  expect(await keptText()).toBe(w("mine"))
})

for (const file of ["one", null])
  test(`text whose starting version is not known waits for an edit, file ${file === null ? "gone" : "there"}`, async () => {
    const { browser, keptText, onDisk, open } = realFile(file)
    browser.kept.setItem("rove.web.textDraft old k", JSON.stringify({ text: "mine", at: 1 }))
    const { doc, now } = await open("new")
    expect(now().text).toBe("mine")
    await doc.save()
    expect(onDisk()).toBe(file)
    expect(unsaved(now())).toBe(true)
    expect(await keptText()).toBe("mine")
  })

test("text kept over somebody's version with Keep my edits still waits for an edit in another window", async () => {
  const { agent, crash, onDisk, open } = realFile("one")
  const left = await crash(w("mine"))
  agent("theirs")
  await left.doc.refresh()
  left.doc.keepMine()
  left.drafts.flush()
  await turn()
  const { doc, now } = await open("new")
  expect(now()).toMatchObject({ text: w("mine"), held: true, conflict: undefined })
  await doc.save()
  expect(onDisk()).toBe("theirs")
})

test("two tabs that open the same left text write it once, and what is typed on in one is not lost", async () => {
  const { crash, onDisk, open } = realFile("one")
  await crash(w("mine"))
  const [a, b] = [await open("a"), await open("b")]
  await Promise.all([a.doc.save(), b.doc.save()])
  await b.doc.refresh()
  expect(onDisk()).toBe(w("mine"))
  expect([unsaved(a.now()), unsaved(b.now())]).toEqual([false, false])

  const again = realFile("one")
  await again.crash(w("mine"))
  const [c, d] = [await again.open("c"), await again.open("d")]
  d.doc.edit(w("mine and more"))
  await c.doc.save()
  await d.doc.save()
  expect(again.onDisk()).toBe(w("mine"))
  expect(d.now()).toMatchObject({ text: w("mine and more"), conflict: { disk: { text: w("mine") } } })
})

test("two devices with different left text do not replace each other", async () => {
  const { crash, keptText, onDisk, open } = realFile("one")
  const phone = keepsBrowser()
  await crash(w("from the desk"))
  await crash(w("from the phone"), phone)
  const [desk, hand] = [await open("desk"), await open("hand", phone)]
  await Promise.all([desk.doc.save(), hand.doc.save()])
  expect(onDisk()).toBe(w("from the desk"))
  expect(hand.now()).toMatchObject({ text: w("from the phone"), conflict: { disk: { text: w("from the desk") } } })
  expect(await keptText(phone)).toBe(w("from the phone"))
})

test("text of a tab that is still open and being typed in is left to that tab", async () => {
  const { crash, onDisk, open } = realFile("one")
  const live = await crash(w("typing"))
  const { doc, now } = await open("beside")
  await sleep(2)
  live.doc.edit(w("typing on"))
  live.drafts.flush()
  await turn()
  await doc.save()
  expect(onDisk()).toBe("one")
  expect(now()).toMatchObject({ text: w("typing"), held: true })
  await live.doc.save()
  expect(onDisk()).toBe(w("typing on"))
})

test("a save that fails says so, keeps the text, and is tried again", async () => {
  const { at, crash, keptText, onDisk, open } = realFile("one")
  await crash(w("mine"))
  const { doc, now } = await open("new")
  at.offline = true
  await doc.save()
  expect(now()).toMatchObject({ text: w("mine"), error: "offline" })
  expect(onDisk()).toBe("one")
  expect(await keptText()).toBe(w("mine"))
  at.offline = false
  await doc.save()
  expect(onDisk()).toBe(w("mine"))
  expect(now()).toMatchObject({ error: undefined, held: false })
})

test("text left again by a closed page that could not save it is still saved by the next one", async () => {
  const { at, crash, onDisk, open } = realFile("one")
  await crash(w("mine"))
  const { doc } = await open("closed")
  at.offline = true
  doc.open()()
  await doc.settle()
  await turn()
  await turn()
  at.offline = false
  const { doc: next } = await open("next")
  await next.save()
  expect(onDisk()).toBe(w("mine"))
})
})
