import { expect, test } from "bun:test"
import { isSent, sentMark } from "../src/editor/sent-text.ts"
import { textDrafts } from "../src/editor/text-drafts.ts"
import { setup, turn, until } from "./fixtures/text-doc.ts"

const ROOM = 1500
const LONG = "b".repeat(999)
const MARK = "\uFEFF"

async function lostReply(name: string, start: string, sent: string) {
  const set = setup(start, name, ROOM)
  const { doc } = await set.open()
  set.file.lose = true
  doc.edit(sent)
  await doc.save()
  set.file.lose = false
  doc.edit(`a${sent}`)
  set.windows.one.flush()
  expect(set.windows.one.unstored.get().size).toBe(0)
  const reload = async () => {
    const page = await set.open(textDrafts(set.disks, "one"))
    await until(() => page.now().phase === "ready")
    expect(page.now().text).toBe(`a${sent}`)
    return page
  }
  return { ...set, doc, reload }
}

test("with room for one text only, a page that lost a save's reply knows that save after a reload", async () => {
  for (const [name, mark, end] of [
    ["lf", "", "\n"],
    ["crlf", "", "\r\n"],
    ["mark and crlf", MARK, "\r\n"],
  ] as const) {
    const { file, reload } = await lostReply(`own ${name}`, `${mark}one${end}`, `${LONG}${end}`)
    expect(file.text).toBe(`${mark}${LONG}${end}`)
    const { doc, now, close } = await reload()
    expect(now().conflict, name).toBeUndefined()
    await doc.save()
    expect(file.text).toBe(`${mark}a${LONG}${end}`)
    close()
  }
})

test("a change by someone else after the lost reply is asked about, even one letter long", async () => {
  for (const theirs of [`${LONG}c`, `${LONG.slice(1)}cb`, "short"]) {
    const { file, reload } = await lostReply(`theirs ${theirs.slice(-3)}`, "one", `${LONG}b`)
    file.text = theirs
    const { doc, now, close } = await reload()
    expect(now().conflict?.disk?.text).toBe(theirs)
    await doc.save()
    expect(file.text).toBe(theirs)
    close()
  }
})

test("once a page knows its own save, the next one still checks the disk", async () => {
  const { file, reload } = await lostReply("checks", "one", LONG)
  const { doc, now, close } = await reload()
  expect(now().conflict).toBeUndefined()
  file.text = "theirs"
  await doc.save()
  expect(now().conflict?.disk?.text).toBe("theirs")
  expect(file.text).toBe("theirs")
  close()
})

test("after someone else's change was seen, the sent text coming back is still someone else's", async () => {
  for (const reloads of [false, true]) {
    const { file, doc: first, reload } = await lostReply(`put back ${reloads}`, "one", LONG)
    file.text = "theirs"
    await first.refresh()
    expect(first.state.get().conflict?.disk?.text).toBe("theirs")
    first.keepNow()
    const page = reloads ? await reload() : null
    const doc = page?.doc ?? first
    file.text = LONG
    await doc.refresh()
    expect(doc.state.get().conflict?.disk?.text).toBe(LONG)
    await doc.save()
    expect(file.text).toBe(LONG)
    page?.close()
  }
})

test("a reload that first sees someone else's change forgets the sent text for the next reload too", async () => {
  const { file, reload } = await lostReply("put back later", "one", LONG)
  file.text = "theirs"
  const one = await reload()
  expect(one.now().conflict?.disk?.text).toBe("theirs")
  one.doc.keepNow()
  file.text = LONG
  const two = await reload()
  expect(two.now().conflict?.disk?.text).toBe(LONG)
  two.close()
})

test("a second save that fails after a lost reply does not turn the first into someone else's change", async () => {
  for (const reloads of [false, true]) {
    const { file, open } = setup("one", `twice ${reloads}`)
    const first = await open()
    file.lose = true
    first.doc.edit("one two")
    await first.doc.save()
    file.lose = false
    file.away = true
    first.doc.edit("one two three")
    await first.doc.save()
    if (reloads) await first.shut()
    file.away = false
    const page = reloads ? await open() : first
    await page.doc.refresh()
    await until(() => page.now().phase === "ready")
    expect(page.now().conflict).toBeUndefined()
    await page.doc.save()
    expect(file.text).toBe("one two three")
    page.close()
  }
})

test("a save after a lost reply still asks about a change by someone else", async () => {
  const { file, open } = setup("one", "between")
  const { doc, now, close } = await open()
  file.lose = true
  doc.edit("one two")
  await doc.save()
  file.lose = false
  file.text = "theirs"
  doc.edit("one two three")
  await doc.save()
  expect(now().conflict?.disk?.text).toBe("theirs")
  expect(file.text).toBe("theirs")
  close()
})

test("a draft equal to what is on disk is saved, whatever was sent before it", async () => {
  const { disks, open } = setup("two", "equal")
  const stored = { text: "two", base: "rev:one", held: false, sent: "never arrived", at: 1, over: [] }
  disks.setItem("rove.web.textDraft one equal", JSON.stringify(stored))
  const { now, close } = await open()
  expect(now()).toMatchObject({ text: "two", disk: { text: "two" } })
  expect(now().conflict).toBeUndefined()
  close()
})

test("a draft that holds the sent text itself, or a mark that cannot be read", async () => {
  for (const [name, sent, conflict] of [
    ["text", "two", false],
    ["other text", "twx", true],
    ["nothing", undefined, true],
    ["empty mark", {}, true],
    ["length only", { chars: 3 }, true],
  ] as const) {
    const { disks, file, open } = setup("two", `stored ${name}`)
    const stored = { text: "three", base: "rev:one", held: false, sent, at: 1, over: [] }
    disks.setItem(`rove.web.textDraft gone stored ${name}`, JSON.stringify(stored))
    const { doc, now, close } = await open()
    await turn()
    expect(now().text, name).toBe("three")
    expect(now().conflict !== undefined, name).toBe(conflict)
    if (conflict) await doc.save()
    expect(file.text, name).toBe("two")
    close()
  }
})

test("a mark is the length and SHA-256 of the text", () => {
  expect(sentMark("abc")).toEqual({
    chars: 3,
    sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  })
  expect(isSent("abd", sentMark("abc"))).toBe(false)
  expect(isSent("abc", sentMark("abc"))).toBe(true)
})
