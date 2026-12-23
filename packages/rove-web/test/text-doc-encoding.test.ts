import { expect, test } from "bun:test"
import type { DiskText } from "rove-bridge/protocol"
import { TextDoc, type TextSource, restAfter } from "../src/editor/text-doc.ts"
import { type Drafts, textDrafts } from "../src/editor/text-drafts.ts"
import { storage } from "./fixtures/draft-storage.ts"

type Encoding = NonNullable<DiskText["encoding"]>

function file(start: DiskText, encoding?: Encoding) {
  const disk = { now: start, encoding, picked: undefined as Encoding | undefined, sent: [] as string[], reads: 0 }
  const source: TextSource = {
    key: "file",
    name: "a.txt",
    read: async (known) => {
      disk.reads++
      if (known === disk.now.rev) return "unchanged"
      if (!disk.encoding) return disk.now
      if (disk.picked !== disk.encoding) return { text: "", rev: disk.now.rev, readOnly: "encoding" }
      return { ...disk.now, encoding: disk.encoding }
    },
    write: async (text, base) => {
      disk.sent.push(text)
      if (base !== disk.now.rev) return { conflict: disk.now }
      disk.now = { text, rev: `${disk.now.rev}+` }
      return { rev: disk.now.rev }
    },
    pick: (next) => {
      disk.picked = next
    },
  }
  return { disk, source }
}

const opened = async (source: TextSource, drafts: Drafts) => {
  const doc = new TextDoc(source, drafts)
  const close = doc.open()
  await Bun.sleep(1)
  return { doc, close, state: () => doc.state.get() }
}

test("the mark at the start of a file is not part of the text and is still there after a save", async () => {
  const { disk, source } = file({ text: "\uFEFFold", rev: "1" })
  const { doc, close, state } = await opened(source, textDrafts(storage(), "one"))
  expect(state().text).toBe("old")
  doc.edit("typed over all of it")
  await doc.save()
  expect(disk.now.text).toBe("\uFEFFtyped over all of it")
  disk.now = { text: "\uFEFFtheirs", rev: "9" }
  doc.edit("mine")
  await doc.save()
  expect(state().conflict?.disk?.text).toBe("theirs")
  await doc.overwrite()
  expect(disk.now.text).toBe("\uFEFFmine")
  close()
})

test("a draft brings its encoding back when the picked one was forgotten", async () => {
  const drafts = textDrafts(storage(), "one")
  drafts.set("file", { text: "城市!", base: "1", held: true, encoding: "gb18030" })
  const { disk, source } = file({ text: "城市", rev: "1" }, "gb18030")
  const { close, state } = await opened(source, drafts)
  expect(disk.picked).toBe("gb18030")
  expect(state()).toMatchObject({ text: "城市!", held: true, disk: { text: "城市", encoding: "gb18030" } })
  expect(disk.sent).toEqual([])
  close()
})

test("a draft keeps its encoding while the file on disk conflicts with it", async () => {
  const drafts = textDrafts(storage(), "one")
  drafts.set("file", { text: "城市!", base: "0", held: false, encoding: "gb18030" })
  const { source } = file({ text: "城", rev: "1" }, "gb18030")
  const { doc, close, state } = await opened(source, drafts)
  expect(state().conflict?.disk?.text).toBe("城")
  doc.edit("城市!!")
  expect(drafts.take("file")).toMatchObject({ text: "城市!!", encoding: "gb18030" })
  close()
})

test("a draft without its encoding waits for a pick, is not written before it, and is kept when the file changes", async () => {
  const drafts = textDrafts(storage(), "one")
  drafts.set("file", { text: "城市!", base: "1", held: false, sent: "城" })
  const { disk, source } = file({ text: "城市", rev: "1" }, "gb18030")
  const { doc, close, state } = await opened(source, drafts)
  expect(state().disk?.readOnly).toBe("encoding")
  await doc.save()
  disk.now = { text: "城市 changed", rev: "2" }
  await doc.refresh()
  expect(disk.sent).toEqual([])
  expect(drafts.has("file")).toBe(true)
  source.pick?.("gb18030")
  await doc.readAgain()
  expect(state()).toMatchObject({ text: "城市!", conflict: { disk: { text: "城市 changed" } } })
  expect(disk.sent).toEqual([])
  close()
})

test("a large file that keeps changing is read again only after a rest", async () => {
  expect(restAfter(100_000, 5000)).toBe(0)
  expect(restAfter(10_000_000, 200)).toBe(10_000)
  expect(restAfter(10_000_000, 3000)).toBe(30_000)
  expect(restAfter(50_000_000, 30_000)).toBe(60_000)
  const { disk, source } = file({ text: "x".repeat(2_000_000), rev: "1" })
  const { doc, close } = await opened(source, textDrafts(storage(), "one"))
  const look = async () => {
    doc.look()
    await Bun.sleep(1)
  }
  disk.now = { text: "y".repeat(2_000_000), rev: "2" }
  await look()
  expect(doc.state.get().text[0]).toBe("y")
  disk.now = { text: "z", rev: "3" }
  await look()
  expect(disk.reads).toBe(2)
  await doc.refresh()
  expect(doc.state.get().text).toBe("z")
  await look()
  expect(disk.reads).toBe(4)
  close()
})
