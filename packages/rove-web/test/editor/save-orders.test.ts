import { afterAll, beforeAll, expect, test } from "bun:test"
import type { DiskText, TextWrite } from "rove-bridge/protocol"
import { TextDoc, type TextSource } from "../../src/editor/text-doc.ts"
import { textDrafts } from "../../src/editor/text-drafts.ts"
import { storage } from "../fixtures/draft-storage.ts"
import { fakeNavigator, mount } from "./rich-stand.ts"
import { randomFrom } from "./rich-words-kit.ts"

let restore = () => {}
beforeAll(() => {
  restore = fakeNavigator()
})
afterAll(() => restore())

const START = "# Plan\n\nFirst words.\n"
const AGENT = "# Plan of the agent\n\nFirst words.\n"
const LETTERS = "ABCDEFGHJK"

interface Call {
  readonly kind: "read" | "write"
  land?: () => void
  answer?: () => void
}

const title = (text: string) => text.split("\n")[0]

const settled = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve()
}

async function open() {
  const disk = { text: START, history: [START], undone: "" }
  const put = (text: string) => {
    disk.text = text
    disk.history.push(text)
  }
  const calls: Call[] = []
  const ask = <T>(kind: Call["kind"], at: () => T) =>
    new Promise<T>((done) => {
      const call: Call = { kind }
      call.land = () => {
        const got = at()
        call.land = undefined
        call.answer = () => {
          calls.splice(calls.indexOf(call), 1)
          done(got)
        }
      }
      calls.push(call)
    })
  const now = (): DiskText => ({ text: disk.text, rev: disk.text })
  const source: TextSource = {
    key: "orders",
    name: "typed.md",
    read: (known) => ask("read", () => (known === disk.text ? "unchanged" : now())),
    write: (text, base) =>
      ask("write", (): TextWrite => {
        if (disk.text === text) return { rev: text }
        if (disk.text !== base) return { conflict: now() }
        if (title(disk.text) !== title(text)) disk.undone ||= `${disk.text} by ${text}`
        put(text)
        return { rev: text }
      }),
  }
  const answerAll = async () => {
    for (; calls.length; await settled()) {
      calls[0]?.land?.()
      calls[0]?.answer?.()
    }
  }
  const doc = new TextDoc(source, textDrafts(storage(), "one"))
  const close = doc.open()
  await settled()
  await answerAll()
  const { real, sync } = mount(doc)
  let drawn = doc.state.get().outside
  let typed = ""
  const draw = () => {
    const { outside } = doc.state.get()
    if (outside === drawn) return
    drawn = outside
    sync.arrive()
  }
  const type = () => {
    const letter = LETTERS[typed.length] as string
    typed += letter
    real.view.dispatch(real.state.tr.insertText(letter, real.state.doc.content.size - 1))
  }
  const shown = () => sync.markdown.save(real.state.doc)
  const rest = async () => {
    for (let i = 0; i < 6; i++) {
      await answerAll()
      draw()
      sync.send()
      void doc.refresh()
      await settled()
      await answerAll()
      draw()
      sync.send()
      void doc.save()
      await settled()
    }
    await answerAll()
    draw()
  }
  const end = () => {
    real.destroy()
    close()
  }
  return { doc, sync, disk, put, calls, type, draw, shown, rest, end, typed: () => typed }
}

type Stand = Awaited<ReturnType<typeof open>>

const oldest = (it: Stand, kind: Call["kind"], step: "land" | "answer") =>
  it.calls.find((one) => one.kind === kind)?.[step]?.()

const ACTS: readonly (readonly [weight: number, name: string, run: (it: Stand) => void])[] = [
  [3, "type", (it) => it.typed().length < LETTERS.length && it.type()],
  [3, "hand in", (it) => it.sync.send()],
  [3, "save", (it) => void it.doc.save()],
  [3, "look", (it) => void it.doc.refresh()],
  [3, "the read lands", (it) => oldest(it, "read", "land")],
  [3, "the read is answered", (it) => oldest(it, "read", "answer")],
  [3, "the write lands", (it) => oldest(it, "write", "land")],
  [3, "the write is answered", (it) => oldest(it, "write", "answer")],
  [2, "draw", (it) => it.draw()],
  [2, "the agent writes", (it) => it.put(AGENT)],
  [1, "the first version is written back", (it) => it.put(START)],
]

function wrong(it: Stand): string | null {
  const { conflict, text } = it.doc.state.get()
  const shown = it.shown()
  if (it.disk.undone) return `an agent's title was replaced without asking: ${JSON.stringify(it.disk.undone)}`
  if (!conflict && (text !== it.disk.text || shown !== text))
    return `no conflict, but disk ${JSON.stringify(it.disk.text)}, document ${JSON.stringify(text)}, editor ${JSON.stringify(shown)}`
  if (conflict && conflict.disk?.text !== it.disk.text) return "the conflict shows another version than the one on disk"
  const lost = [...it.typed()].filter(
    (letter) => !shown.includes(letter) && !it.disk.history.some((one) => one.includes(letter)),
  )
  return lost.length ? `typed and gone: ${lost.join("")}` : null
}

test("whatever the order of typing, saving, looking and an agent's writes, both texts are kept or asked about", async () => {
  const kinds = new Map<string, { order: string; said: string; seen: number }>()
  for (let seed = 1; seed <= 400; seed++) {
    const { byWeight } = randomFrom(seed)
    const it = await open()
    const order: string[] = []
    for (let i = 0; i < 24; i++) {
      const [name, run] = byWeight(ACTS.map(([weight, name, run]) => [weight, [name, run] as const] as const))
      order.push(name)
      run(it)
      await settled()
    }
    await it.rest()
    const said = wrong(it)
    if (said) {
      const key = said.replace(/[A-K]/g, "").slice(0, 60)
      const before = kinds.get(key)
      kinds.set(
        key,
        before ? { ...before, seen: before.seen + 1 } : { order: `${seed}: ${order.join(", ")}`, said, seen: 1 },
      )
    }
    it.end()
  }
  expect([...kinds.values()]).toEqual([])
}, 20_000)

for (const [what, theirs] of [
  ["another text", AGENT],
  ["the text it had before", START],
] as const)
  test(`a save that landed, then ${what} written before its answer came`, async () => {
    const it = await open()
    it.type()
    it.sync.send()
    void it.doc.save()
    await settled()
    it.calls[0]?.land?.()
    it.put(theirs)
    it.type()
    it.sync.send()
    it.calls[0]?.answer?.()
    await settled()
    await it.rest()
    expect(it.doc.state.get().conflict?.disk?.text).toBe(theirs)
    expect(it.shown()).toBe("# Plan\n\nFirst words.AB\n")
    expect(it.disk.text).toBe(theirs)
    it.end()
  })
