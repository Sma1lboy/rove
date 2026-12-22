import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"
import type { AppModel } from "../src/model.ts"
import { deliver, outbox } from "../src/transcript/outbox.tsx"

const page = globalThis.window
beforeAll(() => {
  globalThis.window = { matchMedia: () => ({ matches: false }) } as unknown as typeof window
})
afterAll(() => {
  globalThis.window = page
})
afterEach(() => outbox.set({}))

function archivedModel(taskId: string, broken: Set<string>) {
  const calls: string[] = []
  let archived = true
  let up = false
  const request = async (op: string, args: { prompt?: string }) => {
    calls.push(args.prompt ?? op)
    await Promise.resolve()
    if (broken.has(op)) throw new Error(`${op} refused`)
    if (op === "task.archive") archived = false
    return { delivered: true }
  }
  const model = {
    tasks: { get: () => ({ tasks: [], archived: archived ? [{ id: taskId, archived: true }] : [] }) },
    tabs: { get: () => ({ [taskId]: [{ id: "tab-1", kind: "engine", engineAlive: up }] }) },
    act: request,
    refreshTabsNow: async () => {
      calls.push("tabs")
      up = calls.filter((call) => call === "tabs").length > 1
    },
    client: { request },
  } as unknown as AppModel
  return { model, calls }
}

test("messages to an archived session unarchive and reopen it once, wait for its engine, then go in the order typed", async () => {
  const { model, calls } = archivedModel("a1", new Set())
  await Promise.all([deliver(model, "a1", "tab-1", "one", false), deliver(model, "a1", "tab-1", "two", false)])
  await deliver(model, "a1", "tab-1", "three", false)
  expect(calls).toEqual(["task.archive", "term.revive", "tabs", "tabs", "one", "two", "three"])
})

test("a message whose session did not reopen stays with its reason, and Resend reopens it before sending", async () => {
  const broken = new Set(["term.revive"])
  const { model, calls } = archivedModel("a2", broken)
  await expect(deliver(model, "a2", "tab-1", "go on", false)).rejects.toThrow()
  const item = outbox.get()["a2/tab-1"]?.[0]
  expect(item).toMatchObject({ text: "go on", failed: "term.revive refused" })
  broken.clear()
  await deliver(model, "a2", "tab-1", "go on", false, { again: item?.id })
  expect(calls).toEqual(["task.archive", "term.revive", "term.revive", "tabs", "tabs", "go on"])
})
