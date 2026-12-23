import { expect, test } from "bun:test"
import {
  addNote,
  docNotes,
  dropNotes,
  dropSent,
  editNote,
  follow,
  moveNotes,
  notesMessage,
  notesOn,
  placeOf,
} from "../src/docs/notes/doc-notes.ts"
import { keptLists } from "../src/lib/kept/kept-lists.ts"

const DOC = "# Plan\n\nShip the limiter first.\n\nThen the login.\n\n# Later\n\nSessions.\n"
const at = (line: number, to = line) => placeOf(DOC, { from: line, to, text: DOC.split("\n")[line - 1] as string })
const seen = ({ from, to, fate }: ReturnType<typeof at>) => ({ from, to, fate })

test("a note moves with its passage when text is added or removed around it", () => {
  const note = at(5)
  expect(seen(follow(note, `Intro.\n\n${DOC}`))).toEqual({ from: 7, to: 7, fate: "same" })
  expect(seen(follow(note, DOC.replace("Ship the limiter first.\n\n", "")))).toEqual({ from: 3, to: 3, fate: "same" })
  expect(seen(follow(note, DOC.replace("# Plan", "# A\n\nb\n\n# Plan").replace("Sessions.", "Gone.")))).toEqual({
    from: 9,
    to: 9,
    fate: "same",
  })
})

test("a rewritten passage keeps its note, and one that was deleted says so until it returns", () => {
  const note = at(5)
  const rewritten = follow(note, DOC.replace("Then the login.", "Then\nthe sign-in page."))
  expect(seen(rewritten)).toEqual({ from: 5, to: 6, fate: "changed" })
  const gone = follow(rewritten, DOC.replace("Then the login.\n\n", ""))
  expect(gone.fate).toBe("gone")
  expect(seen(follow(gone, DOC))).toEqual({ from: 5, to: 5, fate: "same" })
  expect(follow(note, "").fate).toBe("gone")
  expect(follow(note, "Something else entirely.\n").fate).toBe("gone")
})

test("of several identical lines, the note stays on the one between its own neighbours", () => {
  const text = "a\n\n- [ ] todo\n\nb\n\n- [ ] todo\n\nc\n"
  const note = placeOf(text, { from: 7, to: 7, text: "todo" })
  expect(follow(note, text.replace("b\n\n", "b\n\n1\n\n2\n\n3\n\n").replace("a\n\n", "")).from).toBe(11)
  expect(follow(note, `${"x\n".repeat(4)}${text}`).from).toBe(11)
})

test("windows line endings do not matter", () => {
  expect(seen(follow(at(5), `Intro.\n\n${DOC}`.replace(/\n/g, "\r\n")))).toEqual({ from: 7, to: 7, fate: "same" })
})

test("the message lists every note in document order with its lines and words, and says which passages changed", () => {
  addNote("k", { ...at(9), fate: "gone" }, "why?")
  addNote("k", { ...at(5), fate: "changed" }, "  before Monday \n")
  addNote("k", at(3), "   ")
  const message = notesMessage("/docs/plan.md", notesOn("k"))
  expect(message.indexOf("before Monday")).toBeLessThan(message.indexOf("why?"))
  expect(message).toContain("/docs/plan.md")
  expect(message).toContain("> Then the login.\nbefore Monday")
  expect(message.split("> ")).toHaveLength(3)
  dropNotes(
    "k",
    notesOn("k").map((note) => note.id),
  )
  expect(docNotes.get()).toEqual({})
})

test("a renamed document brings its notes to the ones already kept under the new name", () => {
  addNote("old", at(3), "first")
  addNote("new", at(5), "second")
  moveNotes("old", "new")
  expect(notesOn("old")).toEqual([])
  expect(notesOn("new").map((note) => note.body)).toEqual(["second", "first"])
  dropNotes(
    "new",
    notesOn("new").map((note) => note.id),
  )
})

test("a note reworded while the list was being sent stays", () => {
  addNote("k", at(3), "one")
  addNote("k", at(5), "two")
  const sent = notesOn("k")
  editNote("k", sent[1]?.id as string, "two, but better")
  dropSent("k", sent)
  expect(notesOn("k").map((note) => note.body)).toEqual(["two, but better"])
  dropSent("k", notesOn("k"))
})

test("two windows keep each other's lists", () => {
  const bag = new Map<string, string>()
  const real = Object.getOwnPropertyDescriptor(globalThis, "localStorage")
  const fake = {
    getItem: (key: string) => bag.get(key) ?? null,
    setItem: (key: string, text: string) => void bag.set(key, text),
    removeItem: (key: string) => void bag.delete(key),
  }
  Object.defineProperty(globalThis, "localStorage", { value: fake, configurable: true })
  try {
    const isItem = (raw: unknown): raw is { id: string } => typeof (raw as { id?: unknown })?.id === "string"
    const [a, b] = [keptLists("kept", isItem), keptLists("kept", isItem)]
    a.change("x", (list) => [...list, { id: "1" }])
    b.change("y", (list) => [...list, { id: "2" }])
    b.change("x", (list) => [...list, { id: "3" }])
    a.change("x", (list) => list.filter(({ id }) => id !== "1"))
    expect(JSON.parse(bag.get("kept") ?? "")).toEqual({ y: [{ id: "2" }], x: [{ id: "3" }] })
  } finally {
    if (real) Object.defineProperty(globalThis, "localStorage", real)
    else Reflect.deleteProperty(globalThis, "localStorage")
  }
})
