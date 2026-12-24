import { expect, test } from "bun:test"
import { TextDoc, savedFirst, unsaved } from "../src/editor/text-doc.ts"
import { textDrafts } from "../src/editor/text-drafts.ts"
import { setup } from "./fixtures/text-doc.ts"

test("a change made elsewhere shows by itself while nothing is unsaved here", async () => {
  const { file, open } = setup("one")
  const { doc, now } = await open()
  file.text = "two"
  await doc.refresh()
  expect(now()).toMatchObject({ text: "two", conflict: undefined })
})

test("a save never replaces a version this page has not seen", async () => {
  const { file, open } = setup("one")
  const { doc, now } = await open()
  doc.edit("mine")
  file.text = "theirs"
  await doc.save()
  expect(file.text).toBe("theirs")
  expect(now()).toMatchObject({ text: "mine", conflict: { disk: { text: "theirs" } } })
  doc.edit("mine 2")
  await doc.save()
  expect(file.text).toBe("theirs")
})

test("overwrite replaces only the version the person saw", async () => {
  const { file, open } = setup("one")
  const { doc, now } = await open()
  doc.edit("mine")
  file.text = "theirs"
  await doc.save()
  file.text = "theirs again"
  await doc.overwrite()
  expect(file.text).toBe("theirs again")
  expect(now().conflict?.disk?.text).toBe("theirs again")
  await doc.overwrite()
  expect(file.text).toBe("mine")
  expect(unsaved(now())).toBe(false)
})

test("keep mine writes nothing until the next edit, also after a reload of the page", async () => {
  const { file, open } = setup("one")
  const first = await open()
  first.doc.edit("mine")
  file.text = "theirs"
  await first.doc.save()
  first.doc.keepMine()
  await first.doc.save()
  first.close()
  expect(file.text).toBe("theirs")
  const { doc, now } = await open()
  expect(now()).toMatchObject({ text: "mine", held: true, conflict: undefined })
  await doc.save()
  expect(file.text).toBe("theirs")
  doc.edit("mine 2")
  await doc.save()
  expect(file.text).toBe("mine 2")
})

test("undoing a reload brings the text back with its conflict", async () => {
  const { file, open } = setup("one")
  const { doc, now } = await open()
  doc.edit("mine")
  file.text = "theirs"
  await doc.refresh()
  const before = doc.reload()
  expect(now()).toMatchObject({ text: "theirs", conflict: undefined })
  if (before) doc.undoReload(before)
  expect(now()).toMatchObject({ text: "mine", conflict: { disk: { text: "theirs" } } })
  expect(file.text).toBe("theirs")
})

test("text that could not be saved comes back after a reload, against the version it was typed on", async () => {
  const { file, open } = setup("one")
  const first = await open()
  file.fail = true
  first.doc.edit("mine")
  await first.doc.save()
  expect(first.now().error).toBe("offline")
  await first.shut()
  file.fail = false
  file.text = "theirs"
  const { now } = await open()
  expect(now()).toMatchObject({ text: "mine", conflict: { disk: { text: "theirs" } } })
})

test("what is typed during a save is saved too when the page closes", async () => {
  const { file, open } = setup("one")
  const { doc, shut } = await open()
  doc.edit("two")
  file.during = () => {
    file.during = () => {}
    doc.edit("three")
  }
  await shut()
  expect(file.writes).toEqual(["two", "three"])
})

test("a file deleted elsewhere asks before unsaved text is dropped or the file comes back", async () => {
  const { file, open } = setup("one")
  const { doc, now } = await open()
  doc.edit("mine")
  file.text = null
  await doc.save()
  expect(now().conflict).toEqual({ disk: null })
  expect(file.text).toBeNull()
  await doc.overwrite()
  expect(file.text as string | null).toBe("mine")
  file.text = null
  await doc.refresh()
  expect(now().phase).toBe("gone")
})

test("text stays when the version on disk turns into something that cannot be edited", async () => {
  const { file, open } = setup("one")
  const { doc, now } = await open()
  doc.edit("mine")
  file.text = "binary"
  file.binary = true
  await doc.save()
  doc.keepMine()
  expect(now()).toMatchObject({ text: "mine", conflict: { disk: { readOnly: "binary" } } })
})

test("one window's save leaves the other window's unsaved text alone", async () => {
  const { file, open, disks, windows } = setup("one")
  const a = await open("one")
  const b = await open("two")
  b.doc.edit("typed in b")
  file.text = "theirs"
  await b.doc.save()
  windows.two.flush()
  await a.doc.refresh()
  a.doc.edit("typed in a")
  await a.doc.save()
  expect(file.text).toBe("typed in a")
  const reloaded = new TextDoc(b.doc.source, textDrafts(disks, "two"))
  await reloaded.refresh()
  expect(reloaded.state.get()).toMatchObject({ text: "typed in b", conflict: { disk: { text: "typed in a" } } })
})

test("text left by a closed window comes back in another, and is saved there", async () => {
  const { file, open, windows } = setup("one")
  const a = await open("one")
  file.fail = true
  a.doc.edit("left behind")
  await a.doc.save()
  windows.one.flush()
  file.fail = false
  const b = await open("two")
  expect(b.now()).toMatchObject({ text: "left behind", held: "restored" })
  await b.doc.save()
  expect(file.writes).toEqual(["left behind"])
})

test("undo after a reload works when something was typed since, also during its save", async () => {
  const { file, open } = setup("one")
  const { doc, now } = await open()
  doc.edit("mine")
  file.text = "theirs"
  await doc.refresh()
  const before = doc.reload()
  doc.edit("theirs!")
  const saving = doc.save()
  if (before) doc.undoReload(before)
  await saving
  expect(now()).toMatchObject({ text: "mine", conflict: { disk: { text: "theirs!" } } })
  expect(file.text).toBe("theirs!")
})

test("a save whose reply was lost is not taken for someone else's change", async () => {
  const { file, open } = setup("one")
  const { doc, now } = await open()
  doc.edit("two")
  file.lose = true
  await doc.save()
  file.lose = false
  doc.edit("three")
  await doc.save()
  expect(now().conflict).toBeUndefined()
  await doc.save()
  expect(file.text).toBe("three")
})

test("saving first waits for a save under way and then writes what was typed since", async () => {
  const { file, open } = setup("one", "first-0")
  const { doc } = await open()
  doc.edit("two")
  void doc.save()
  doc.edit("three")
  expect(await savedFirst("first-0")).toBeNull()
  expect(file.writes).toEqual(["two", "three"])
})

test("saving first covers a document that was just closed", async () => {
  const { file, open } = setup("one", "first-1")
  const { doc, close } = await open()
  doc.edit("two")
  void doc.save()
  doc.edit("three")
  close()
  expect(await savedFirst("first-1")).toBeNull()
  expect(file.text).toBe("three")
})

test("saving first says what is still unsaved and overwrites nothing", async () => {
  const { file, open } = setup("one", "first-2")
  const { doc, close } = await open()
  doc.edit("mine")
  file.fail = true
  expect(await savedFirst("first-2")).toMatchObject({ error: "offline" })
  file.fail = false
  file.text = "theirs"
  expect(await savedFirst("first-2")).toMatchObject({ conflict: { disk: { text: "theirs" } } })
  doc.keepMine()
  expect(await savedFirst("first-2")).toMatchObject({ held: true })
  expect(file.text).toBe("theirs")
  await doc.refresh()
  close()
})

test("saving first writes the text back when it was undone while a save was under way", async () => {
  const { file, open } = setup("one", "undone")
  file.slow = 5
  const { doc, close } = await open()
  doc.edit("two")
  void doc.save()
  doc.edit("one")
  expect(await savedFirst("undone")).toBeNull()
  expect(file.writes).toEqual(["two", "one"])
  close()
})

test("saving first keeps up with somebody who is still typing", async () => {
  const { file, open } = setup("one", "typing")
  const { doc, close } = await open()
  const more = ["three", "four"]
  file.during = () => {
    const next = more.shift()
    if (next) doc.edit(next)
  }
  doc.edit("two")
  expect(await savedFirst("typing")).toBeNull()
  expect(file.text).toBe("four")
  close()
})

test("a read-only file is saved without asking, and that it was read-only is said once", async () => {
  const { file, open } = setup("one")
  const { doc, locked } = await open()
  file.locked = true
  for (const text of ["mine", "mine 2"]) {
    doc.edit(text)
    await doc.save()
  }
  expect(file.writes).toEqual(["mine", "mine 2"])
  expect(locked).toEqual(["mine"])
})

test("a second change saved beside the file stays named until the conflict is settled", async () => {
  const { file, open } = setup("one")
  const { doc, now } = await open()
  file.keptAt = "/w/k.rove-1a2b3c4d.md"
  doc.edit("mine")
  file.text = "theirs"
  await doc.save()
  expect(now().conflict).toMatchObject({ disk: { text: "theirs" }, kept: file.keptAt })
  file.text = "theirs 2"
  await doc.refresh()
  expect(now().conflict).toMatchObject({ disk: { text: "theirs 2" }, kept: file.keptAt })
})

test("the change saved beside the file is still named after the page loads again, in this tab or another", async () => {
  const kept = "/w/k.rove-1a2b3c4d.md"
  for (const tab of ["one", "two"]) {
    for (const theirs of ["theirs 2", "mine"]) {
      const { file, open, disks, windows } = setup("one", `named in ${tab}, ${theirs}`)
      const { doc } = await open()
      doc.edit("mine")
      windows.one.flush()
      file.keptAt = kept
      file.text = "theirs"
      await doc.save()
      windows.one.flush()
      file.keptAt = ""
      file.text = theirs
      const again = await open(textDrafts(disks, tab))
      expect(again.now(), `${tab}, ${theirs}`).toMatchObject({
        text: "mine",
        conflict: { disk: { text: theirs }, kept },
      })
      again.doc.reload()
      expect(again.now().conflict).toBeUndefined()
      again.doc.edit("next")
      file.text = "later"
      await again.doc.save()
      expect(again.now().conflict?.disk?.text).toBe("later")
      expect(again.now().conflict?.kept).toBeUndefined()
    }
  }
})

test("saving first asks an open editor for what it has not handed over yet", async () => {
  const { file, open } = setup("one", "editor")
  const { doc, close } = await open()
  doc.editors.add(() => doc.edit("still in the editor"))
  expect(await savedFirst("editor")).toBeNull()
  expect(file.text).toBe("still in the editor")
  close()
})

for (const [what, change] of [
  ["deleted", { text: null }],
  ["made unreadable as text", { text: "x", binary: true }],
] as const)
  test(`words an editor still holds are kept when the file is ${what}`, async () => {
    const { file, open, windows } = setup("one")
    const { doc, now, close } = await open()
    doc.editors.add(() => doc.edit("still typing"))
    Object.assign(file, change)
    await doc.refresh()
    expect(now()).toMatchObject({ phase: "ready", text: "still typing" })
    expect(now().conflict).toBeDefined()
    expect(windows.one.take(doc.slot)?.text).toBe("still typing")
    close()
  })

test("an editor is left to merge a change to a file it can still show", async () => {
  const { file, open } = setup("one")
  const { doc, now } = await open()
  let asked = 0
  doc.editors.add(() => void asked++)
  file.text = "two"
  await doc.refresh()
  expect([asked, now().text]).toEqual([0, "two"])
})
