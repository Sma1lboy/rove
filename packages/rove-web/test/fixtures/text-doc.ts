import type { DiskText } from "rove-bridge/protocol"
import { BridgeRequestError } from "../../src/bridge.ts"
import { TextDoc, type TextSource } from "../../src/editor/text-doc.ts"
import { textDrafts } from "../../src/editor/text-drafts.ts"
import { storage } from "./draft-storage.ts"

const rev = (text: string) => `rev:${text}`

export function setup(initial: string | null, key = "k") {
  const file = {
    text: initial,
    writes: [] as string[],
    fail: false,
    keptAt: "",
    locked: false,
    lose: false,
    binary: false,
    slow: 0,
    slowRead: 0,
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
    read: async (known) => {
      const got = file.text !== null && rev(file.text) === known ? "unchanged" : disk()
      if (file.slowRead) await Bun.sleep(file.slowRead)
      return got
    },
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
    const left: string[] = []
    const doc = new TextDoc(source, windows[window], () => left.push(doc.state.get().text))
    const close = doc.open()
    await Bun.sleep(1)
    return { doc, close, left, now: () => doc.state.get() }
  }
  return { file, open, disks, windows }
}
