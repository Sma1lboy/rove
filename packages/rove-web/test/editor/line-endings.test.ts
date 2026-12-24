import { expect, test } from "bun:test"
import { history, insertNewline, redo, undo } from "@codemirror/commands"
import { EditorState, type StateCommand, Transaction, type TransactionSpec } from "@codemirror/state"
import { keepEndings, rawText, setCrlf, splitEndings } from "../../src/editor/line-endings.ts"

const RAW = "\uFEFFone\r\ntwo\nthree\r\n\r\nfour\rfive\nlast"

const outside = Transaction.addToHistory.of(false)

function editor(raw: string, newGroupDelay = 0) {
  const { text, crlf } = splitEndings(raw)
  let state = EditorState.create({
    doc: text,
    extensions: [EditorState.lineSeparator.of("\n"), history({ newGroupDelay }), keepEndings(crlf)],
  })
  const change = (spec: TransactionSpec) => {
    state = state.update(spec).state
  }
  return {
    change,
    raw: () => rawText(state),
    at: (line: number, end = false) => {
      const found = state.doc.line(line)
      change({ selection: { anchor: end ? found.to : found.from } })
    },
    type: (text: string) => change(state.replaceSelection(text)),
    run: (command: StateCommand) =>
      command({
        state,
        dispatch: (tr) => {
          state = tr.state
        },
      }),
  }
}

test("a file with mixed line endings comes back as it was", () => {
  expect(editor(RAW).raw()).toBe(RAW)
})

test("typing, a new line and Backspace never split a line ending", () => {
  const e = editor("one\r\ntwo\nthree\r\n")
  e.at(1, true)
  e.type("X")
  expect(e.raw()).toBe("oneX\r\ntwo\nthree\r\n")
  e.run(insertNewline)
  e.type("Y")
  expect(e.raw()).toBe("oneX\nY\r\ntwo\nthree\r\n")
  e.at(3)
  e.change({ changes: { from: e.raw().indexOf("two") - 2, to: e.raw().indexOf("two") - 1 } })
  expect(e.raw()).toBe("oneX\nYtwo\nthree\r\n")
})

test("undo and redo bring every line ending back", () => {
  const e = editor(RAW)
  const states = [e.raw()]
  const edits = [
    () => e.change({ changes: { from: 3, to: 12, insert: "a\nb" } }),
    () => e.change({ changes: { from: 0, insert: "top\n" } }),
    () => e.change({ changes: { from: 2, to: 9 } }),
  ]
  for (const edit of edits) {
    edit()
    states.push(e.raw())
  }
  for (const before of states.slice(0, -1).reverse()) {
    e.run(undo)
    expect(e.raw()).toBe(before)
  }
  for (const after of states.slice(1)) {
    e.run(redo)
    expect(e.raw()).toBe(after)
  }
})

test("text that arrives from disk brings its own line endings", () => {
  const e = editor("a\r\nb\nc")
  const { text, crlf } = splitEndings("a\nb\r\nc\r\n")
  e.change({ changes: { from: 0, to: 5, insert: text }, effects: setCrlf.of(crlf) })
  expect(e.raw()).toBe("a\nb\r\nc\r\n")
})

test("replacing exactly one line break leaves no half of it behind", () => {
  const e = editor("one\r\ntwo\nthree\r\n")
  e.change({ changes: { from: 3, to: 4, insert: " " } })
  expect(e.raw()).toBe("one two\nthree\r\n")
  e.run(undo)
  expect(e.raw()).toBe("one\r\ntwo\nthree\r\n")
  e.run(redo)
  expect(e.raw()).toBe("one two\nthree\r\n")
})

test("text that arrives after a deletion, and an undo after that, write no stray character", () => {
  const e = editor("a\nbb\r\ncc\r\ndd\r\n")
  e.change({ changes: { from: 4, to: 11 } })
  const { text, crlf } = splitEndings("new\nbb")
  e.change({ changes: { from: 0, to: 1, insert: "new" }, effects: setCrlf.of(crlf), annotations: outside })
  expect(e.raw()).toBe(text)
  e.run(undo)
  expect(e.raw().replaceAll("\r\n", "\n")).toBe("new\nbb\ncc\ndd\n")
})

test("everything deleted and brought back, then edited at both ends, keeps what is between", () => {
  const e = editor("a\r\nb\nc\r\nd")
  e.change({ changes: { from: 0, to: 7 } })
  e.run(undo)
  e.change({ changes: { from: 0, insert: "X" } })
  e.change({ changes: { from: 8, insert: "Y" } })
  expect(e.raw()).toBe("Xa\r\nb\nc\r\ndY")
})

test("typing the opened text again by hand, then undoing it, flips no line ending", () => {
  const e = editor("a\r\na\nend")
  e.change({ changes: { from: 0, to: 2 } })
  expect(e.raw()).toBe("a\nend")
  e.change({ changes: { from: 2, insert: "a\n" } })
  e.run(undo)
  expect(e.raw()).toBe("a\nend")
})

function random(seed: number) {
  let at = seed
  return (below: number) => {
    at = (at * 48271) % 2147483647
    return at % below
  }
}

const lines = (pick: (below: number) => number) =>
  Array.from({ length: 8 }, (_, i) => `${i}${pick(2) ? "\r\n" : "\n"}`).join("")

test("random edits keep every line ending they do not delete", () => {
  const pick = random(7)
  for (let round = 0; round < 500; round++) {
    const raw = lines(pick)
    const e = editor(raw)
    let model = raw.replaceAll("\r\n", "|")
    for (let step = 0; step < 10; step++) {
      const from = pick(model.length + 1)
      const to = Math.min(model.length, from + pick(5))
      const insert = ["", "x", "yz"][pick(3)] as string
      e.change({ changes: { from, to, insert } })
      model = model.slice(0, from) + insert + model.slice(to)
      expect(e.raw()).toBe(model.replaceAll("|", "\r\n"))
    }
  }
})

test("random edits, undos and redos leave no stray character, and undoing all of them gives the file back", () => {
  const pick = random(11)
  for (let round = 0; round < 500; round++) {
    const raw = lines(pick)
    const e = editor(raw, pick(2) * 10_000)
    for (let step = 0; step < 12; step++) {
      const what = pick(4)
      const length = e.raw().replaceAll("\r\n", "\n").length
      const from = pick(length + 1)
      const to = Math.min(length, from + pick(5))
      if (what === 0) e.run(undo)
      else if (what === 1) e.run(redo)
      else e.change({ changes: { from, to, insert: ["", "x", "\n", "y\nz"][pick(4)] }, userEvent: "input.type" })
      expect(e.raw().replaceAll("\r\n", "\n")).not.toContain("\r")
    }
    for (let i = 0; i < 20; i++) e.run(undo)
    expect(e.raw()).toBe(raw)
  }
})
