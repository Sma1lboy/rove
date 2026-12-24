import { expect, test } from "bun:test"
import { history, redo, undo, undoDepth } from "@codemirror/commands"
import { Transaction, type TransactionSpec } from "@codemirror/state"
import { endingFor, keepUndo, startState } from "../../src/editor/kept-undo.ts"
import { rawText } from "../../src/editor/line-endings.ts"
import { outsideEdit } from "../../src/editor/outside-change.ts"

const lines = (mark = "") => Array.from({ length: 60 }, (_, i) => `line ${i}${mark}\n`).join("")

function open(slot: string, raw: string) {
  const create = (text: string, ending: string) => startState(slot, text, ending, history({ newGroupDelay: 0 }))
  let state = create(raw, endingFor(slot, raw))
  const act = (spec: TransactionSpec | Transaction) => {
    state = spec instanceof Transaction ? spec.state : state.update(spec).state
  }
  const agent = (next: string) => {
    const ending = endingFor(slot, next)
    if (ending !== state.lineBreak) {
      keepUndo(slot, state)
      state = create(next, ending)
    }
    const change = outsideEdit(state, next)
    if (change) act(change)
    expect(rawText(state)).toBe(next)
  }
  expect(rawText(state)).toBe(raw)
  const swap = (from: string, to: string) => {
    const at = state.doc.toString().indexOf(from)
    act({ changes: { from: at, to: at + from.length, insert: to } })
  }
  const run = (command: typeof undo) => command({ state, dispatch: act })
  return {
    text: () => rawText(state),
    past: () => undoDepth(state),
    caret: () => state.selection.main.head,
    put: (at: number) => act({ selection: { anchor: at } }),
    swap,
    agent,
    undo: () => run(undo),
    redo: () => run(redo),
    close: () => keepUndo(slot, state),
  }
}

test("undo and redo go on after the file was closed and opened again", () => {
  const first = open("same", lines())
  first.swap("line 5\n", "line five\n")
  first.swap("line 9\n", "")
  first.close()
  const again = open("same", first.text())
  again.undo()
  expect(again.text()).toBe(lines().replace("line 5\n", "line five\n"))
  again.undo()
  expect(again.text()).toBe(lines())
  again.close()
  const third = open("same", lines())
  third.redo()
  expect(third.text()).toBe(lines().replace("line 5\n", "line five\n"))
})

test("undo after an agent changed other places takes back only what was typed", () => {
  const first = open("agent", lines())
  first.swap("line 30\n", "")
  first.close()
  const agent = first.text().replace("line 1\n", "one\nand a half\n").replace("line 58\n", "from the agent\n")
  const again = open("agent", agent)
  expect(again.text()).toBe(agent)
  again.undo()
  expect(again.text()).toBe(agent.replace("line 31\n", "line 30\nline 31\n"))
})

test("undo never takes away what an agent wrote over the typed words", () => {
  const first = open("over", lines())
  first.swap("line 30\n", "typed here\n")
  first.close()
  const again = open("over", first.text().replace("typed here\n", "the agent's own line\n"))
  again.undo()
  expect(again.text()).toContain("the agent's own line\n")
})

test("mixed line endings survive closing, opening and undoing", () => {
  const raw = "one\r\ntwo\nthree\r\nfour\n"
  const first = open("mixed", raw)
  first.swap("two\n", "2\n")
  first.close()
  const again = open("mixed", first.text())
  expect(again.text()).toBe("one\r\n2\nthree\r\nfour\n")
  again.undo()
  expect(again.text()).toBe(raw)
})

test("undo leaves an agent's line whole, however much it shares with the typed one", () => {
  for (const [typed, agent] of [
    ["status: draft\n", "status: done\n"],
    ["🟢 ok\n", "🔴 ok\n"],
  ] as const) {
    const file = open(typed, "x\nend\n")
    file.swap("end\n", `${typed}end\n`)
    file.agent(`x\n${agent}end\n`)
    file.undo()
    expect(file.text()).toBe(`x\n${agent}end\n`)
  }
})

test("undo still takes back a last line without a line break after an agent added more", () => {
  const file = open("last", "a\n")
  file.swap("a\n", "a\nmine")
  file.agent("a\nmine\ntheirs\n")
  file.undo()
  expect(file.text()).toBe("a\n\ntheirs\n")
})

test("the cursor stays in its line when an agent changes the end of it", () => {
  const file = open("caret", "one two\n")
  file.put(3)
  file.agent("one three\n")
  expect(file.caret()).toBe(3)
})

test("undo and the line endings survive an agent mixing them", () => {
  const first = open("mixing", "a\r\nb\r\nc\r\n")
  first.swap("a\n", "")
  first.swap("c", "C")
  first.close()
  const again = open("mixing", "b\r\nC\r\nfrom an agent\n")
  again.undo()
  expect(again.text()).toBe("b\r\nc\r\nfrom an agent\n")
  again.undo()
  expect(again.text()).toBe("a\r\nb\r\nc\r\nfrom an agent\n")
})

test("undo after the only odd line ending was deleted and the file reopened brings it back", () => {
  const raw = "a\r\nb\nc\r\n"
  const first = open("odd", raw)
  first.swap("b\n", "")
  first.close()
  const again = open("odd", first.text())
  again.undo()
  expect(again.text()).toBe(raw)
})

test("a deleted line comes back with its own line ending after agents changed other lines", () => {
  const file = open("own", "a\r\nb\nc\r\nd\n")
  file.swap("a\n", "")
  file.agent("b\nc\r\nD\n")
  file.agent("b\nc\r\nD\r\ne\n")
  file.undo()
  expect(file.text()).toBe("a\r\nb\nc\r\nD\r\ne\n")
  file.redo()
  expect(file.text()).toBe("b\nc\r\nD\r\ne\n")
})

test("a line deleted before an agent took every CRLF away comes back without one", () => {
  const file = open("unix", "a\r\nb\nc\r\n")
  file.swap("a\n", "")
  file.agent("b\nc\n")
  file.undo()
  expect(file.text()).toBe("a\nb\nc\n")
})

test("only so much text is kept: the oldest file goes first, and one that is too large is not kept", () => {
  const half = "x".repeat(9_000_000)
  const typed = (slot: string, text: string) => {
    const file = open(slot, `a${text}`)
    file.swap("a", "b")
    file.close()
    return `b${text}`
  }
  const texts = ["big 1", "big 2", "big 3"].map((slot) => [slot, typed(slot, half)] as const)
  expect(texts.map(([slot, text]) => open(slot, text).past())).toEqual([0, 1, 1])
  const huge = typed("huge", "x".repeat(20_000_000))
  expect(open("huge", huge).past()).toBe(0)
  expect(open("big 3", texts[2]?.[1] ?? "").past()).toBe(1)
})

test("a file emptied by hand counts with the text that undo would bring back", () => {
  const file = open("emptied", "x".repeat(20_000_001))
  file.swap("x".repeat(20_000_001), "")
  file.close()
  expect(open("emptied", "").past()).toBe(0)
})

test("a file nobody typed in keeps nothing", () => {
  open("quiet", "a\n").close()
  expect(open("quiet", "b\n").past()).toBe(0)
})

test("random typing, agent edits, closing and undoing never lose an agent's line", () => {
  let seed = 11
  const pick = (below: number) => {
    seed = (seed * 48271) % 2147483647
    return seed % below
  }
  const end = () => (pick(2) ? "\r\n" : "\n")
  for (let round = 0; round < 300; round++) {
    const slot = `random ${round}`
    let file = open(slot, Array.from({ length: 6 }, (_, i) => `line ${i}${end()}`).join(""))
    let theirs: string[] = []
    for (let step = 0; step < 12; step++) {
      const rows: string[] = file.text().match(/[^\n]*\n/g) ?? []
      const row = pick(rows.length + 1)
      const mine = !theirs.includes(rows[row] ?? "")
      const kind = pick(4)
      if (kind === 0 && mine) file.swap((rows[row] ?? "").replace("\r\n", "\n"), pick(2) ? "" : `typed ${step}\n`)
      else if (kind === 1) {
        const line = `agent ${step}${end()}`
        theirs = theirs.filter((one) => one !== rows[row])
        rows.splice(row, pick(2), line)
        theirs = [...theirs.filter((one) => rows.includes(one)), line]
        file.agent(rows.join(""))
      } else if (kind === 2) {
        const text = file.text()
        file.close()
        file = open(slot, text)
      } else if (pick(2)) file.undo()
      else file.redo()
      for (const line of theirs) expect(file.text()).toContain(line.trimEnd())
    }
    while (file.past()) file.undo()
    for (const line of theirs) expect(file.text()).toContain(line.trimEnd())
  }
})
