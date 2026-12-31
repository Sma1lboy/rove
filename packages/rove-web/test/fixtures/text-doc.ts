import { expect } from "bun:test"
import type { DiskText } from "rove-bridge/protocol"
import { TextDoc, type TextSource } from "../../src/editor/text-doc.ts"
import { type Drafts, textDrafts } from "../../src/editor/text-drafts.ts"
import { storage } from "./draft-storage.ts"

const PATIENCE_MS = 5000

export const turn = (): Promise<void> => new Promise((done) => setTimeout(done))

export async function until(ready: () => boolean): Promise<void> {
  const late = performance.now() + PATIENCE_MS
  while (!ready() && performance.now() < late) await Bun.sleep(1)
  expect(ready()).toBe(true)
}

const rev = (text: string) => `rev:${text.length > 1000 ? Bun.hash(text) : text}`

export function setup(initial: string | null, key = "k", room?: number) {
  const file = {
    text: initial,
    writes: [] as string[],
    fail: false,
    away: false,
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
      if (file.away) throw new Error("offline")
      return got
    },
    write: async (text, base) => {
      if (file.slow) await Bun.sleep(file.slow)
      if (file.fail || file.away) throw new Error("offline")
      if ((disk()?.rev ?? null) !== base) return { conflict: disk(), ...(file.keptAt ? { kept: file.keptAt } : {}) }
      file.text = text
      file.writes.push(text)
      file.during()
      if (file.lose) throw new Error("reply lost")
      return { rev: rev(text), ...(file.locked ? { locked: true } : {}) }
    },
  }
  const disks = storage(room)
  const windows = { one: textDrafts(disks, "one"), two: textDrafts(disks, "two") }
  const open = async (window: keyof typeof windows | Drafts = "one") => {
    const left: string[] = []
    const locked: string[] = []
    const doc = new TextDoc(
      source,
      typeof window === "string" ? windows[window] : window,
      () => left.push(doc.state.get().text),
      () => locked.push(doc.state.get().text),
    )
    const close = doc.open()
    await turn()
    const shut = async () => {
      close()
      await doc.settle()
      await turn()
    }
    return { doc, close, shut, left, locked, now: () => doc.state.get() }
  }
  return { file, open, disks, windows }
}
