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

const { draftText, forgetNoteDrafts, noteDrafts, openNoteDraft, restoreNoteDrafts, typeNoteDraft } = await import(
  "../src/review/note-drafts.ts"
)

const draft = (key: string, over: object = {}) => ({ key, taskId: "T1", filePath: "a.ts", line: 4, from: "", ...over })
const reload = () => restoreNoteDrafts()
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
  expect(JSON.parse(kept.get("rove.web.noteDrafts") ?? "[]")).toHaveLength(100)
  forgetNoteDrafts("T1")
  expect(now()).toEqual([["d119", "text"]])
  forgetNoteDrafts("T2")
  expect(kept.size).toBe(0)
})

test("a store another version wrote is skipped, not trusted", () => {
  kept.set("rove.web.noteDrafts", JSON.stringify([{ key: "x" }, 4, null]))
  reload()
  expect(now()).toEqual([])
  kept.set("rove.web.noteDrafts", "{broken")
  reload()
  expect(now()).toEqual([])
})
