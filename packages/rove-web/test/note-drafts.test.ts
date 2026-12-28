import { afterAll, beforeEach, expect, test } from "bun:test"

const kept = new Map<string, string>()
const before = globalThis.sessionStorage
const storage = {
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => void kept.set(key, value),
  removeItem: (key: string) => void kept.delete(key),
}
Object.defineProperty(globalThis, "sessionStorage", { value: storage, configurable: true, writable: true })
afterAll(() =>
  Object.defineProperty(globalThis, "sessionStorage", { value: before, configurable: true, writable: true }),
)

const {
  draftText,
  forgetNoteDrafts,
  leaveNoteDraft,
  noteDrafts,
  openNoteDraft,
  restoreNoteDrafts,
  revealNoteBox,
  typeNoteDraft,
} = await import("../src/review/note-drafts.ts")
const { getDraft, restoreDrafts, setDraft } = await import("../src/terminal/composer/term-drafts.ts")
const NOTES = "form/review-notes"

const draft = (key: string, over: object = {}) => ({ key, taskId: "T1", filePath: "a.ts", line: 4, from: "", ...over })
const reload = () => {
  restoreDrafts()
  restoreNoteDrafts()
}
const now = () => noteDrafts.get().map((d) => [d.key, draftText(d)])

beforeEach(() => {
  kept.clear()
  reload()
})

test("a half-written note survives a reload, per session, with its place and code", () => {
  openNoteDraft(draft("d1", { code: "+x" }))
  typeNoteDraft("d1", "why does")
  openNoteDraft(draft("d2", { taskId: "T2" }))
  typeNoteDraft("d2", "other")
  reload()
  expect(now()).toEqual([
    ["d1", "why does"],
    ["d2", "other"],
  ])
  expect(noteDrafts.get()[0]).toMatchObject({ taskId: "T1", filePath: "a.ts", line: 4, code: "+x" })
})

test("opening another note keeps the one with text and drops the untouched one", () => {
  openNoteDraft(draft("typed"))
  typeNoteDraft("typed", "keep me")
  openNoteDraft(draft("blank"))
  openNoteDraft(draft("next"))
  expect(now().map(([key]) => key)).toEqual(["typed", "next"])
  reload()
  expect(now()).toEqual([["typed", "keep me"]])
})

test("deleting a session clears its drafts, and storage stays bounded", () => {
  for (let i = 0; i < 120; i++) {
    openNoteDraft(draft(`d${i}`, { taskId: i === 119 ? "T2" : "T1" }))
    typeNoteDraft(`d${i}`, "text")
  }
  expect(JSON.parse(getDraft(NOTES))).toHaveLength(100)
  forgetNoteDrafts("T1")
  expect(now()).toEqual([["d119", "text"]])
  forgetNoteDrafts("T2")
  expect(getDraft(NOTES)).toBe("")
})

test("a store another version wrote is skipped, not trusted", () => {
  setDraft(NOTES, JSON.stringify([{ key: "x" }, 4, null]))
  reload()
  expect(now()).toEqual([])
  setDraft(NOTES, "{broken")
  reload()
  expect(now()).toEqual([])
})

test("Escape puts a note away with its text, and drops one with none", () => {
  openNoteDraft(draft("typed"))
  typeNoteDraft("typed", "half a thought")
  leaveNoteDraft("typed")
  openNoteDraft(draft("blank"))
  leaveNoteDraft("blank")
  reload()
  expect(noteDrafts.get()).toMatchObject([{ key: "typed", closed: true }])
  openNoteDraft(noteDrafts.get()[0] ?? draft("missing"))
  expect(noteDrafts.get()[0]?.closed).toBeUndefined()
  expect(now()).toEqual([["typed", "half a thought"]])
})

test("opening a note brings its whole box into view, the buttons too, not only the text field", () => {
  const asked: unknown[] = []
  const box = { scrollIntoView: (how: unknown) => asked.push(how) }
  revealNoteBox({ closest: (selector: string) => (selector === "[data-note-box]" ? box : null) } as never)
  expect(asked).toEqual([{ block: "nearest" }])
})
