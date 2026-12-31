import { expect, test } from "bun:test"
import { clearOf } from "@sma1lboy/rove-ui/toaster.tsx"
import { dismissTaskToasts, dismissToast, dismissToastsAbout, toast, toasts } from "../src/ui.ts"

test("a task that re-enters an error while its card is up shows one card, not a stack", () => {
  toasts.set([])
  toast("✕ daily-digest", "error")
  toast("✕ daily-digest", "error")
  toast("✕ other task", "error")
  expect(toasts.get().map((t) => t.text)).toEqual(["✕ daily-digest", "✕ other task"])
})

test("dismissTaskToasts dismisses only notices belonging to the opened task", () => {
  toasts.set([])
  toast("? first", "info", { label: "Open", run() {}, taskId: "task-1" })
  toast("? second", "info", { label: "Open", run() {}, taskId: "task-2" })
  dismissTaskToasts("task-1")
  expect(
    toasts
      .get()
      .filter((t) => !t.leaving)
      .map((t) => t.text),
  ).toEqual(["? second"])
})

test("semantic toast tones are preserved and deduplicated per tone", () => {
  toasts.set([])
  toast("build green", "success")
  toast("build green", "success")
  toast("need answer", "question")
  toast("build green", "error")
  expect(toasts.get().map((t) => [t.text, t.tone])).toEqual([
    ["build green", "success"],
    ["need answer", "question"],
    ["build green", "error"],
  ])
})

test("same-label bot notices remain actionable per conversation, and hiding the bot clears every tab", () => {
  toasts.set([])
  const show = (taskId: string, tabId: string) =>
    toast("Yuzu · Claude", "success", { label: "Open", run() {}, taskId, tabId })
  show("a", "tab-1")
  show("a", "tab-1")
  show("a", "tab-2")
  show("b", "tab-1")
  expect(toasts.get()).toHaveLength(3)
  dismissTaskToasts("a", "tab-2")
  expect(toasts.get().map((t) => [t.action?.taskId, t.action?.tabId])).toEqual([
    ["a", "tab-1"],
    ["b", "tab-1"],
  ])
  dismissTaskToasts("a")
  expect(toasts.get().map((t) => t.action?.taskId)).toEqual(["b"])
  toasts.set([])
})

test("a toast moves past the controls it would cover, and stays put when there is no room", () => {
  expect(clearOf(16, 32, 800, [[60, 90]])).toBe(16)
  expect(
    clearOf(16, 32, 800, [
      [20, 48],
      [70, 100],
    ]),
  ).toBe(104)
  expect(clearOf(16, 32, 120, [[0, 110]])).toBe(16)
})

test("a toast on a crowded form fits a tight gap, and with no gap at all still leaves the first button free", () => {
  const close = [37, 81] as const
  const title = [114, 158] as const
  expect(clearOf(52, 36, 300, [close, title, [195, 300]])).toBe(158)
  expect(clearOf(52, 60, 300, [close, title, [195, 300]])).toBe(81)
})

test("a notice about one file is dropped alone, even beside another file of the same name", () => {
  for (const { id } of toasts.get()) dismissToast(id)
  toast("notes.md isn't saved", "error", undefined, undefined, "file:one/notes.md")
  toast("notes.md isn't saved", "error", undefined, undefined, "file:two/notes.md")
  toast("something else")
  dismissToastsAbout("file:one/notes.md")
  expect(toasts.get().map(({ about, text }) => about ?? text)).toEqual(["file:two/notes.md", "something else"])
})

test("a toast on a message box moves to the nearest place that leaves box and controls free", () => {
  const box = [31, 260] as const
  const controls = [
    [38, 74],
    [270, 306],
  ] as const
  expect(clearOf(16, 64, 900, controls, [box])).toBe(310)
  expect(clearOf(16, 64, 900, controls, [])).toBe(78)
})

test("with no free place a toast covers what is beside a message box, and never the box", () => {
  const buttons = [
    [0, 50],
    [310, 330],
  ] as const
  const box = [60, 300] as const
  const at = clearOf(16, 56, 380, buttons, [box])
  expect(at >= box[1] || at + 56 <= box[0]).toBe(true)
  expect(at + 56).toBeLessThanOrEqual(380)
})
