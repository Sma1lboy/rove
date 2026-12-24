import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"
import { BridgeRequestError } from "../src/bridge.ts"
import type { AppModel } from "../src/model.ts"
import { draftKey, getDraft } from "../src/terminal/composer/term-drafts.ts"
import { deliver, keptOutbox, landed, outbox } from "../src/transcript/outbox.tsx"
import type { Entry } from "../src/transcript/transcript-data.ts"
import { toasts } from "../src/ui.ts"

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
  const picked: unknown[] = []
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
    selection: { get: () => ({ taskId, tabId: "tab-2" }) },
    select: (...to: unknown[]) => picked.push(to),
    refreshTabsNow: async () => {
      calls.push("tabs")
      up = calls.filter((call) => call === "tabs").length > 1
    },
    client: { request },
  } as unknown as AppModel
  return { model, calls, picked }
}

test("messages to an archived session unarchive and reopen it once, wait for its engine, then go in the order typed", async () => {
  const { model, calls } = archivedModel("a1", new Set())
  await Promise.all([deliver(model, "a1", "tab-1", "one", false), deliver(model, "a1", "tab-1", "two", false)])
  await deliver(model, "a1", "tab-1", "three", false)
  expect(calls).toEqual(["task.archive", "term.revive", "tabs", "tabs", "one", "two", "three"])
})

test("a message whose session did not reopen goes back to the message box, and sending it again reopens first", async () => {
  const broken = new Set(["term.revive"])
  const { model, calls } = archivedModel("a2", broken)
  const both = [deliver(model, "a2", "tab-1", "one", false), deliver(model, "a2", "tab-1", "two", false)]
  expect((await Promise.allSettled(both)).map((sent) => sent.status)).toEqual(["rejected", "rejected"])
  expect(outbox.get()["a2/tab-1"]).toEqual([])
  expect(getDraft(draftKey("a2", "tab-1"))).toBe("one\ntwo")
  broken.clear()
  await deliver(model, "a2", "tab-1", "go on", false)
  expect(calls).toEqual(["task.archive", "term.revive", "term.revive", "tabs", "tabs", "go on"])
})

test("while its session wakes, a message is not taken for answered, and after a reload it can be sent again", async () => {
  const { model } = archivedModel("a3", new Set())
  const sending = deliver(model, "a3", "tab-1", "go on", false)
  const items = outbox.get()["a3/tab-1"] ?? []
  const old: Entry = { index: 7, role: "assistant", at: "", text: "an old reply", tools: [] }
  expect(landed(items, new Map([[items[0]?.id ?? 0, -1]]), [old])).toEqual([])
  const reloaded = keptOutbox(JSON.stringify({ items: { k: items }, since: [] }))
  expect(reloaded.items.k?.[0]?.failed).toEqual({ unconfirmed: true })
  await sending
  expect(landed(outbox.get()["a3/tab-1"] ?? [], new Map(), [old])).toHaveLength(1)
})

test("a message to a session whose worktree was removed builds it again first, and unarchives nothing", async () => {
  const { model, calls } = archivedModel("a5", new Set())
  const row = { id: "a5", kind: "task", branch: "feat", noWorktree: true, worktreeRemoved: true }
  Object.assign(model.tasks, { get: () => ({ tasks: [row], archived: [] }) })
  await deliver(model, "a5", "tab-1", "go on", false)
  expect(calls).toEqual(["task.ensureWorktree", "term.revive", "tabs", "tabs", "go on"])
})

test("sending from another tab's selection moves it to the engine tab the message goes to", async () => {
  const { model, picked } = archivedModel("a4", new Set())
  await deliver(model, "a4", "tab-1", "go on", false)
  expect(picked).toEqual([["a4", "tab-1"]])
})

test("when the engine cannot start, the text is back in the message box without a toast, and goes out once after a fix", async () => {
  const { model, calls } = archivedModel("a5", new Set())
  const failure = { cause: "signIn", engine: "Claude", fix: "claude auth login" }
  let signedIn = false
  const request = model.client.request.bind(model.client)
  Object.assign(model.client, {
    request: async (op: string, args: { prompt?: string }) => {
      if (op === "term.revive" && !signedIn)
        throw new BridgeRequestError("SESSION_FAILED", "not signed in", { failure })
      return request(op, args)
    },
  })
  toasts.set([])
  await expect(deliver(model, "a5", "tab-1", "carry on", false)).rejects.toThrow("not signed in")
  expect(getDraft(draftKey("a5", "tab-1"))).toBe("carry on")
  expect(toasts.get()).toEqual([])
  signedIn = true
  await deliver(model, "a5", "tab-1", "carry on", false)
  expect(calls.filter((call) => call === "carry on")).toHaveLength(1)
})

test("a message to a session whose engine died comes back to the box, and the next send starts the engine first", async () => {
  const calls: string[] = []
  let up = false
  const model = {
    tasks: { get: () => ({ tasks: [{ id: "d1" }], archived: [] }) },
    tabs: { get: () => ({ d1: [{ id: "tab-1", kind: "engine", engineAlive: up }] }) },
    selection: { get: () => ({ taskId: "d1", tabId: "tab-1" }) },
    refreshTabsNow: async () => {},
    client: {
      request: async (op: string, args: { prompt?: string }) => {
        if (op === "term.revive") up = true
        else if (!up)
          throw new BridgeRequestError("ENGINE_NOT_RUNNING", "", { failure: { cause: "signIn", engine: "Claude" } })
        calls.push(args.prompt ?? op)
        return { delivered: true }
      },
    },
  } as unknown as AppModel
  await expect(deliver(model, "d1", "tab-1", "carry on", false)).rejects.toThrow()
  expect(outbox.get()["d1/tab-1"]).toEqual([])
  expect(getDraft(draftKey("d1", "tab-1"))).toBe("carry on")
  await deliver(model, "d1", "tab-1", "carry on", false)
  expect(calls).toEqual(["term.revive", "carry on"])
})
