import { expect, test } from "bun:test"
import { TextDoc, moveDraft } from "../src/editor/text-doc.ts"
import { DRAFTS } from "../src/editor/text-drafts.ts"
import { setup } from "./fixtures/text-doc.ts"

const opened = async (open: ReturnType<typeof setup>["open"]) => {
  const { now } = await open()
  while (now().phase === "loading") await Bun.sleep(1)
  return now()
}

test("closing with text that is not saved is told once, whatever held it back", async () => {
  for (const [why, hold] of [
    [
      "offline",
      (f: { fail: boolean }) => {
        f.fail = true
      },
    ],
    [
      "changed on disk",
      (f: { text: string | null }) => {
        f.text = "theirs"
      },
    ],
    [
      "read-only",
      (f: { locked: boolean }) => {
        f.locked = true
      },
    ],
  ] as const) {
    const { file, open } = setup("one", `closed ${why}`)
    const { doc, close, left } = await open()
    doc.edit("mine")
    hold(file)
    close()
    await Bun.sleep(5)
    expect(left, why).toEqual(["mine"])
  }
  const { open } = setup("one", "closed saved")
  const { doc, close, left } = await open()
  doc.edit("mine")
  close()
  await Bun.sleep(5)
  expect(left).toEqual([])
})

test("closing says nothing while the same file is still open beside it", async () => {
  const { file, open } = setup("one", "beside")
  const a = await open()
  const b = await open()
  file.fail = true
  a.doc.edit("mine")
  b.doc.edit("mine")
  a.close()
  await Bun.sleep(5)
  expect(a.left).toEqual([])
  b.close()
  await Bun.sleep(5)
  expect(b.left).toEqual(["mine"])
})

test("closing says so when the file is open beside it without the text, and the text comes back", async () => {
  const { file, open } = setup("one", "beside clean")
  const a = await open()
  const b = await open()
  a.doc.edit("mine")
  file.text = "theirs"
  await a.doc.save()
  await b.doc.refresh()
  a.close()
  await Bun.sleep(5)
  expect(a.left).toEqual(["mine"])
  b.close()
  await Bun.sleep(5)
  expect((await open()).now().text).toBe("mine")
})

test("text another window took over and saved does not come back from a closed editor", async () => {
  const { file, open, windows } = setup("one", "taken over")
  const a = await open("one")
  a.doc.edit("mine")
  file.text = "theirs"
  await a.doc.save()
  a.close()
  await Bun.sleep(5)
  const b = await open("two")
  expect(b.now().text).toBe("mine")
  await b.doc.overwrite()
  expect(file.text).toBe("mine")
  windows.one.flush()
  file.text = "later"
  expect((await open("two")).now().text).toBe("later")
})

test("opening a document again at once waits for the save of the closed one", async () => {
  const { file, open } = setup("one", "again")
  const first = await open()
  first.doc.edit("two")
  file.slow = 5
  file.slowRead = 15
  first.close()
  const { doc, now, close } = await open()
  void doc.refresh()
  while (now().phase === "loading") await Bun.sleep(1)
  expect(now()).toMatchObject({ phase: "ready", text: "two" })
  close()
})

test("text put back while its deletion is being saved is in the draft", async () => {
  const { file, open, windows } = setup("one", "crossing")
  file.slow = 10
  const { doc } = await open()
  doc.edit("")
  const saving = doc.save()
  doc.edit("one")
  expect(windows.one.take(doc.slot)?.text).toBe("one")
  await saving
})

test("text put back after a save whose reply was lost is not dropped", async () => {
  const { file, open } = setup("one", "lost-reply")
  const { doc } = await open()
  doc.edit("")
  file.lose = true
  await doc.save()
  file.lose = false
  doc.edit("one")
  await doc.refresh()
  expect(doc.state.get().text).toBe("one")
  await doc.save()
  expect(file.text).toBe("one")
})

test("text typed offline is told about when the document was opened again and closed before it showed", async () => {
  const { file, open } = setup("one", "again and gone")
  const first = await open()
  first.doc.edit("mine")
  file.fail = true
  file.slow = 5
  file.slowRead = 20
  first.close()
  const second = await open()
  await Bun.sleep(12)
  second.close()
  await Bun.sleep(30)
  expect([...first.left, ...second.left]).toHaveLength(1)
  expect((await opened(open)).text).toBe("mine")
})

test("a deletion put back while its save fails is told about, and comes back", async () => {
  const { file, open } = setup("one", "crossing offline")
  file.slow = 5
  const { doc, close, left } = await open()
  doc.edit("")
  void doc.save()
  file.lose = true
  doc.edit("one")
  close()
  const kept = () => file.text === "one" || left.length === 1
  for (let i = 0; i < 200 && !kept(); i++) await Bun.sleep(5)
  expect(kept()).toBe(true)
  file.lose = false
  expect((await opened(open)).text).toBe("one")
})

test("words handed in after a rename go to the new name, and the old name is not written", async () => {
  const { file, open } = setup("one", "old name")
  const { doc } = await open()
  const own = new TextDoc(doc.source)
  const close = own.open()
  await Bun.sleep(1)
  own.edit("two")
  moveDraft("old name", "new name")
  own.edit("two three")
  close()
  await Bun.sleep(5)
  expect(DRAFTS.take("new name")?.text).toBe("two three")
  expect(DRAFTS.has("old name")).toBe(false)
  expect(file.writes).toEqual([])
  DRAFTS.delete("new name")
})

test("text held for a deleted file is told about when the document closes", async () => {
  const { file, open } = setup("one", "deleted")
  const { doc, close, left } = await open()
  doc.edit("mine")
  file.text = null
  await doc.refresh()
  close()
  await Bun.sleep(5)
  expect(left).toEqual(["mine"])
  expect((await open()).now()).toMatchObject({ text: "mine", conflict: { disk: null } })
})

test("text put back after its deletion was saved unseen asks when somebody changed the file since", async () => {
  const { file, open } = setup("mine", "put back, then theirs")
  const { doc, now } = await open()
  file.lose = true
  doc.edit("")
  await doc.save()
  doc.edit("mine")
  file.text = "theirs"
  await doc.refresh()
  expect(now().text).toBe("mine")
  expect(now().conflict?.disk?.text).toBe("theirs")
})

test("text put back while its deletion was being saved comes back after the page is gone", async () => {
  const { file, open, windows } = setup("mine", "put back, then gone")
  const { doc } = await open()
  file.lose = true
  doc.edit("")
  await doc.save()
  doc.edit("mine")
  windows.one.flush()
  file.lose = false
  const after = await open()
  expect(after.now().text).toBe("mine")
  await after.doc.save()
  expect(file.text).toBe("mine")
})

test("another window that takes over text put back during a save asks nothing about that save", async () => {
  const { file, open, windows } = setup("mine", "put back, then another window")
  const { doc } = await open()
  file.lose = true
  doc.edit("")
  await doc.save()
  doc.edit("mine")
  windows.one.flush()
  const { now } = await open("two")
  expect(now().text).toBe("mine")
  expect(now().held).toBe(true)
  expect(now().conflict).toBeUndefined()
})
