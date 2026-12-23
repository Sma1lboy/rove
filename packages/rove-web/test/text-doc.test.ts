import { expect, test } from "bun:test"
import type { DiskText } from "rove-bridge/protocol"
import { BridgeRequestError } from "../src/bridge.ts"
import { TextDoc, type TextSource, savedFirst, unsaved } from "../src/editor/text-doc.ts"
import { type DraftStorage, textDrafts } from "../src/editor/text-drafts.ts"

const rev = (text: string) => `rev:${text}`

function storage(room = Number.POSITIVE_INFINITY): DraftStorage {
  const items = new Map<string, string>()
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      if (value.length > room) throw new Error("QuotaExceededError")
      items.set(key, value)
    },
    removeItem: (key) => void items.delete(key),
    key: (i) => [...items.keys()][i] ?? null,
    get length() {
      return items.size
    },
  }
}

function setup(initial: string | null, key = "k") {
  const file = {
    text: initial,
    writes: [] as string[],
    fail: false,
    keptAt: "",
    locked: false,
    lose: false,
    binary: false,
    slow: 0,
    during: () => {},
  }
  const disk = (): DiskText | null =>
    file.text === null
      ? null
      : {
          text: file.binary ? "" : file.text,
          rev: rev(file.text),
          ...(file.binary ? { readOnly: "binary" as const } : {}),
        }
  const source: TextSource = {
    key,
    name: "k.md",
    read: async (known) => (file.text !== null && rev(file.text) === known ? "unchanged" : disk()),
    write: async (text, base, force) => {
      if (file.slow) await Bun.sleep(file.slow)
      if (file.fail) throw new Error("offline")
      if ((disk()?.rev ?? null) !== base) return { conflict: disk(), ...(file.keptAt ? { kept: file.keptAt } : {}) }
      if (file.locked && !force) throw new BridgeRequestError("FILE_READ_ONLY", "read-only")
      file.text = text
      file.writes.push(text)
      file.during()
      if (file.lose) throw new Error("reply lost")
      return { rev: rev(text) }
    },
  }
  const disks = storage()
  const windows = { one: textDrafts(disks, "one"), two: textDrafts(disks, "two") }
  const open = async (window: keyof typeof windows = "one") => {
    const doc = new TextDoc(source, windows[window])
    const close = doc.open()
    await Bun.sleep(1)
    return { doc, close, now: () => doc.state.get() }
  }
  return { file, open, disks, windows }
}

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
  first.close()
  await Bun.sleep(1)
  file.fail = false
  file.text = "theirs"
  const { now } = await open()
  expect(now()).toMatchObject({ text: "mine", conflict: { disk: { text: "theirs" } } })
})

test("what is typed during a save is saved too when the page closes", async () => {
  const { file, open } = setup("one")
  const { doc, close } = await open()
  doc.edit("two")
  file.during = () => {
    file.during = () => {}
    doc.edit("three")
  }
  close()
  await Bun.sleep(5)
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

test("text left by a closed window comes back in another, and is not saved until it is edited", async () => {
  const { file, open, windows } = setup("one")
  const a = await open("one")
  file.fail = true
  a.doc.edit("left behind")
  await a.doc.save()
  windows.one.flush()
  file.fail = false
  const b = await open("two")
  expect(b.now()).toMatchObject({ text: "left behind", held: true })
  await b.doc.save()
  expect(file.writes).toEqual([])
})

test("a draft the browser has no room for is known", () => {
  const drafts = textDrafts(storage(10), "one")
  drafts.set("k", { text: "far too long", base: null, held: false })
  drafts.flush()
  expect(drafts.unstored()).toBe(true)
  drafts.delete("k")
  expect(drafts.unstored()).toBe(false)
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

test("a read-only file is written only after the person says so, then without asking again", async () => {
  const { file, open } = setup("one")
  const { doc, now } = await open()
  file.locked = true
  doc.edit("mine")
  await doc.save()
  expect(now()).toMatchObject({ text: "mine", locked: true, error: undefined })
  doc.edit("mine 2")
  await doc.save()
  expect(file.writes).toEqual([])
  await doc.saveAnyway()
  expect(now().locked).toBe(false)
  doc.edit("mine 3")
  await doc.save()
  expect(file.writes).toEqual(["mine 2", "mine 3"])
})

test("saving a read-only file anyway still never replaces a version this page has not seen", async () => {
  const { file, open } = setup("one")
  const { doc, now } = await open()
  file.locked = true
  doc.edit("mine")
  await doc.save()
  file.text = "theirs"
  await doc.saveAnyway()
  expect(file.text).toBe("theirs")
  expect(now()).toMatchObject({ text: "mine", conflict: { disk: { text: "theirs" } } })
})

test("overwriting a changed file that is also read-only asks about that next", async () => {
  const { file, open } = setup("one")
  const { doc, now } = await open()
  doc.edit("mine")
  file.text = "theirs"
  await doc.save()
  file.locked = true
  await doc.overwrite()
  expect(now()).toMatchObject({ text: "mine", locked: true, conflict: undefined })
  expect(file.text).toBe("theirs")
  await doc.saveAnyway()
  expect(file.text).toBe("mine")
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

test("Save anyway saves after a read-only file changed and the person kept their own text", async () => {
  const { file, open } = setup("one")
  const { doc } = await open()
  file.locked = true
  doc.edit("mine")
  await doc.save()
  file.text = "theirs"
  await doc.refresh()
  doc.keepMine()
  await doc.saveAnyway()
  expect(file.text).toBe("mine")
})

test("saving first says a read-only file was not saved", async () => {
  const { file, open } = setup("one", "first-locked")
  const { doc, close } = await open()
  file.locked = true
  doc.edit("mine")
  expect(await savedFirst("first-locked")).toMatchObject({ locked: true, error: undefined })
  expect(file.text).toBe("one")
  close()
})
