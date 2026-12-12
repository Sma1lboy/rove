import { expect, test } from "bun:test"
import { dismissTaskToasts, toast, toasts } from "../src/ui.ts"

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
