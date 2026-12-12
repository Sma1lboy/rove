import { afterEach, expect, test } from "bun:test"
import type { AppModel } from "../src/model.ts"
import { openRoutineRun } from "../src/open-routine-run.ts"
import { createStore } from "../src/store.ts"
import { page } from "../src/ui.ts"

const original = page.get()
afterEach(() => page.set(original))
const first = { id: "tab-1", kind: "engine" }
const second = { id: "tab-2", kind: "engine" }
const task = { id: "bot", connector: "bot" }
function fixture(tabs = [first, second], row: typeof task & { noWorktree?: boolean } = task) {
  const calls: unknown[] = []
  const selected: unknown[] = []
  const model = {
    tasks: createStore({ tasks: [row] }),
    tabs: createStore({ bot: [first, second] }),
    client: {
      async request(op: string, args: unknown) {
        calls.push([op, args])
        return { tabs }
      },
    },
    select: (id: string, tab: string) => selected.push([id, tab]),
  } as unknown as AppModel
  page.set("routines")
  return { model, calls, selected }
}
test("a historical run opens its recorded engine tab even when another is first", async () => {
  const { model, calls, selected } = fixture()
  expect(await openRoutineRun(model, "bot", "tab-2", () => true)).toBe(true)
  expect(selected).toEqual([["bot", "tab-2"]])
  expect(calls).toEqual([["task.tabs", { taskId: "bot" }]])
  expect(page.get()).toBeNull()
})
test("closed, replaced and ambiguous bot tabs leave the routine open", async () => {
  for (const tabs of [[first], [first, { ...second, kind: "shell" }], [first, second]]) {
    const { model, selected } = fixture(tabs)
    expect(await openRoutineRun(model, "bot", tabs[1] === second ? undefined : "tab-2", () => true)).toBe(false)
    expect(selected).toEqual([])
    expect(page.get()).toBe("routines")
  }
})
test("a late read never overrides navigation and a missing workspace is never provisioned", async () => {
  const { model, selected } = fixture()
  let current = true
  const result = openRoutineRun(model, "bot", "tab-2", () => current)
  current = false
  expect(await result).toBe(false)
  expect(selected).toEqual([])
  const missing = fixture([first], { ...task, noWorktree: true })
  expect(await openRoutineRun(missing.model, "bot", "tab-1", () => true)).toBe(false)
  expect(missing.calls).toEqual([])
  expect(missing.selected).toEqual([])
})
