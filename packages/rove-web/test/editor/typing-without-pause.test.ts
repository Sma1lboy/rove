import { afterAll, beforeAll, expect, test } from "bun:test"
import { TextDoc, type TextSource } from "../../src/editor/text-doc.ts"
import { type DraftStorage, textDrafts } from "../../src/editor/text-drafts.ts"
import { storage } from "../fixtures/draft-storage.ts"
import { fakeNavigator, mount } from "./rich-stand.ts"

const KEY_MS = 80
const TYPE_MS = 12_000
const KEPT_WITHIN_MS = 2000

let restore = () => {}
beforeAll(() => {
  restore = fakeNavigator()
})
afterAll(() => restore())

async function opened(disks: DraftStorage, changedByAgent: boolean) {
  const disk = { text: "start", rev: "1" }
  const source: TextSource = {
    key: "notes.md",
    name: "notes.md",
    read: async (known) => (known === disk.rev ? "unchanged" : { ...disk }),
    write: async () => ({ conflict: { ...disk } }),
  }
  const doc = new TextDoc(source, textDrafts(disks, "before"))
  doc.open()
  await doc.refresh()
  if (changedByAgent) {
    doc.edit("start.")
    Object.assign(disk, { text: "from the agent", rev: "2" })
    await doc.refresh()
    expect(doc.state.get().conflict).toBeDefined()
  }
  return doc
}

const afterCrash = (disks: DraftStorage) => textDrafts(disks, "after").take("notes.md")?.text ?? ""

async function typeOn(key: (n: number) => void): Promise<number> {
  const at: number[] = []
  for (const end = performance.now() + TYPE_MS; performance.now() < end; await Bun.sleep(KEY_MS)) {
    key(at.length)
    at.push(performance.now())
  }
  const crash = performance.now()
  return at.filter((t) => crash - t > KEPT_WITHIN_MS).length
}

test.concurrent.each([
  ["a file", false],
  ["a file an agent changed", true],
] as const)(
  "%s typed in for 12 seconds without a pause is there after a crash",
  async (_, changedByAgent) => {
    const disks = storage()
    const doc = await opened(disks, changedByAgent)
    const { text } = doc.state.get()
    const must = await typeOn(() => doc.edit(`${doc.state.get().text}k`))
    expect(must).toBeGreaterThan(50)
    expect(afterCrash(disks)).toStartWith(text + "k".repeat(must))
  },
  20_000,
)

test.concurrent.each([
  ["letter by letter", 1],
  ["with an input method, one word right after another", 4],
] as const)(
  "a formatted document typed in without a pause, %s, is there after a crash",
  async (_, wordKeys) => {
    const disks = storage()
    const doc = await opened(disks, true)
    const { real, typing, composes, composed } = mount(doc)
    const must = await typeOn((n) => {
      if (wordKeys > 1 && n % wordKeys === 0) {
        if (typing.composing) composed()
        typing.composing = true
        composes()
      }
      real.view.dispatch(real.state.tr.insertText("k", real.state.doc.content.size - 1))
    })
    expect(must).toBeGreaterThan(50)
    expect(afterCrash(disks)).toStartWith(`start.${"k".repeat(must - wordKeys)}`)
  },
  20_000,
)
