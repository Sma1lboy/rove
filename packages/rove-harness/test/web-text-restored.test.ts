import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setImmediate as turn, setTimeout as sleep } from "node:timers/promises"
import { readTextFile, writeTextFile } from "@sma1lboy/rove-daemon/text-file.ts"
import { TextDoc, type TextSource, unsaved } from "rove-web/src/editor/text-doc.ts"
import { textDrafts } from "rove-web/src/editor/text-drafts.ts"
import { storage } from "rove-web/test/fixtures/draft-storage.ts"
import { afterEach, expect, test, vi } from "vitest"

const NAME = "k.md"
const ends: (() => void)[] = []
afterEach(() => {
  for (const end of ends.splice(0)) end()
})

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
  const browser = storage()
  const open = async (window: string, kept = browser) => {
    const drafts = textDrafts(kept, window)
    const doc = new TextDoc(source, drafts)
    ends.push(doc.open())
    await turn()
    return { doc, drafts, now: () => doc.state.get() }
  }
  const crash = async (words: string, kept = browser, window = "crashed") => {
    const drafts = textDrafts(kept, window)
    const doc = new TextDoc(source, drafts)
    await doc.refresh()
    doc.edit(words)
    drafts.flush()
    clearTimeout((doc as unknown as { timer: ReturnType<typeof setTimeout> }).timer)
    return { doc, drafts }
  }
  const onDisk = () => (existsSync(path) ? readFileSync(path, "utf8") : null)
  const keptText = (kept = browser) => textDrafts(kept, "later").take("k")?.text
  return { at, agent, browser, crash, keptText, onDisk, open }
}

test("text a crashed page left is saved by itself when the file is as it was", async () => {
  const { crash, keptText, onDisk, open } = realFile("one")
  await crash("mine")
  const { now } = await open("new")
  expect(now()).toMatchObject({ text: "mine", conflict: undefined })
  expect(onDisk()).toBe("one")
  await vi.waitFor(() => expect(onDisk()).toBe("mine"), 5000)
  await vi.waitFor(() => expect(unsaved(now())).toBe(false))
  expect(now().held).toBe(false)
  expect(keptText()).toBeUndefined()
})

test("a file an agent changed since is not written, and both texts are still there", async () => {
  const { agent, crash, keptText, onDisk, open } = realFile("one")
  await crash("mine")
  agent("theirs")
  const { doc, now } = await open("new")
  await doc.save()
  expect(onDisk()).toBe("theirs")
  expect(now()).toMatchObject({ text: "mine", conflict: { disk: { text: "theirs" } } })
  expect(keptText()).toBe("mine")
})

test("a change that lands between the comparison and the write is not replaced", async () => {
  const { agent, at, crash, keptText, onDisk, open } = realFile("one")
  await crash("mine")
  const { doc, now } = await open("new")
  at.beforeWrite = () => agent("theirs")
  await doc.save()
  expect(onDisk()).toBe("theirs")
  expect(now()).toMatchObject({ text: "mine", conflict: { disk: { text: "theirs" } } })
  expect(keptText()).toBe("mine")
})

for (const file of ["one", null])
  test(`text whose starting version is not known waits for an edit, file ${file === null ? "gone" : "there"}`, async () => {
    const { browser, keptText, onDisk, open } = realFile(file)
    browser.setItem("rove.web.textDraft old k", JSON.stringify({ text: "mine", at: 1 }))
    const { doc, now } = await open("new")
    expect(now().text).toBe("mine")
    await doc.save()
    expect(onDisk()).toBe(file)
    expect(unsaved(now())).toBe(true)
    expect(keptText()).toBe("mine")
  })

test("text kept over somebody's version with Keep my edits still waits for an edit in another window", async () => {
  const { agent, crash, onDisk, open } = realFile("one")
  const left = await crash("mine")
  agent("theirs")
  await left.doc.refresh()
  left.doc.keepMine()
  left.drafts.flush()
  const { doc, now } = await open("new")
  expect(now()).toMatchObject({ text: "mine", held: true, conflict: undefined })
  await doc.save()
  expect(onDisk()).toBe("theirs")
})

test("two tabs that open the same left text write it once, and what is typed on in one is not lost", async () => {
  const { crash, onDisk, open } = realFile("one")
  await crash("mine")
  const [a, b] = [await open("a"), await open("b")]
  await Promise.all([a.doc.save(), b.doc.save()])
  await b.doc.refresh()
  expect(onDisk()).toBe("mine")
  expect([unsaved(a.now()), unsaved(b.now())]).toEqual([false, false])

  const again = realFile("one")
  await again.crash("mine")
  const [c, d] = [await again.open("c"), await again.open("d")]
  d.doc.edit("mine and more")
  await c.doc.save()
  await d.doc.save()
  expect(again.onDisk()).toBe("mine")
  expect(d.now()).toMatchObject({ text: "mine and more", conflict: { disk: { text: "mine" } } })
})

test("two devices with different left text do not replace each other", async () => {
  const { crash, keptText, onDisk, open } = realFile("one")
  const phone = storage()
  await crash("from the desk")
  await crash("from the phone", phone)
  const [desk, hand] = [await open("desk"), await open("hand", phone)]
  await Promise.all([desk.doc.save(), hand.doc.save()])
  expect(onDisk()).toBe("from the desk")
  expect(hand.now()).toMatchObject({ text: "from the phone", conflict: { disk: { text: "from the desk" } } })
  expect(keptText(phone)).toBe("from the phone")
})

test("text of a tab that is still open and being typed in is left to that tab", async () => {
  const { crash, onDisk, open } = realFile("one")
  const live = await crash("typing")
  const { doc, now } = await open("beside")
  await sleep(2)
  live.doc.edit("typing on")
  live.drafts.flush()
  await doc.save()
  expect(onDisk()).toBe("one")
  expect(now()).toMatchObject({ text: "typing", held: true })
  await live.doc.save()
  expect(onDisk()).toBe("typing on")
})

test("a save that fails says so, keeps the text, and is tried again", async () => {
  const { at, crash, keptText, onDisk, open } = realFile("one")
  await crash("mine")
  const { doc, now } = await open("new")
  at.offline = true
  await doc.save()
  expect(now()).toMatchObject({ text: "mine", error: "offline" })
  expect(onDisk()).toBe("one")
  expect(keptText()).toBe("mine")
  at.offline = false
  await doc.save()
  expect(onDisk()).toBe("mine")
  expect(now()).toMatchObject({ error: undefined, held: false })
})

test("text left again by a closed page that could not save it is still saved by the next one", async () => {
  const { at, crash, onDisk, open } = realFile("one")
  await crash("mine")
  const { doc } = await open("closed")
  at.offline = true
  doc.open()()
  await doc.settle()
  await turn()
  at.offline = false
  const { doc: next } = await open("next")
  await next.save()
  expect(onDisk()).toBe("mine")
})
