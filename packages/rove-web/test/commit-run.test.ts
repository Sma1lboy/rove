import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test"
import { COMMIT_ASK } from "@sma1lboy/rove-core/lib/pure/pr/commit-ask.ts"
import type { TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "../src/bridge.ts"
import type { AppModel } from "../src/model.ts"
import { STILL_MS, UNSEEN_MS, commitNow, commitRuns, commitShown, joinCommit } from "../src/review/commit-run.ts"
import { createStore } from "../src/store.ts"
import { attached } from "../src/transcript/outbox.tsx"
import { quoteOf } from "../src/transcript/uploads/refs.ts"

const T = "T-commit"
type Row = { files?: number; head?: string; ahead?: number; tab?: string; queue?: string }

const row = ({ files = 2, head = "a", ahead = 1, tab = "idle", queue = "" }: Row = {}): TaskRow =>
  ({
    id: T,
    kind: "task",
    pr: null,
    changes: { added: files, deleted: 0, ahead, head },
    rowStatus: { kind: tab, since: 0 },
    tabStatus: { "tab-1": { kind: tab, since: 0, queue } },
  }) as unknown as TaskRow

type Message = Record<string, unknown>
const asks = (text: string = COMMIT_ASK): Message => ({
  role: "user",
  timestamp: "2100-01-01T00:00:00Z",
  blocks: [{ type: "text", text }],
})
const says = (text: string): Message => ({ role: "assistant", blocks: [{ type: "text", text }] })
const works = (text = ""): Message => ({
  role: "assistant",
  blocks: [...(text ? [{ type: "text", text }] : []), { type: "tool_call" }],
})
const heard = (messages: readonly Message[], olderCursor: string | null = null) => ({
  "output.read": { history: { messages }, olderCursor },
})

const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve()
}

function session(first: Row = {}, answer: Record<string, unknown> = {}) {
  const tasks = createStore<unknown>({ tasks: [row(first)] })
  const calls: { op: string; args: Record<string, unknown> }[] = []
  const model = {
    tasks,
    remote: createStore([]),
    tabs: createStore({ [T]: [{ id: "tab-1", kind: "engine" }] }),
    engineTarget: () => ({ taskId: T }),
    client: {
      request: async (op: string, args: Record<string, unknown>) => {
        calls.push({ op, args })
        const reply =
          op in answer ? answer[op] : { "task.prompt": { prompt: "Commit it" }, "tab.send": { delivered: true } }[op]
        if (reply instanceof Error) throw reply
        return reply
      },
    },
  } as unknown as AppModel
  let now = row(first)
  return {
    model,
    calls,
    sent: () => calls.filter(({ op }) => op === "tab.send"),
    see: (next: Row) => {
      now = row(next)
      tasks.set({ tasks: [now] })
    },
    shown: () => commitShown(commitRuns.get()[T], now),
  }
}

beforeEach(() => {
  jest.useFakeTimers()
  commitRuns.set({})
})
afterEach(() => {
  jest.useRealTimers()
  commitRuns.set({})
})

describe("Commit", () => {
  test("goes straight to the agent, and pressing it again while it works sends nothing more", async () => {
    const s = session()
    await Promise.all([commitNow(s.model, T), commitNow(s.model, T)])
    await commitNow(s.model, T)
    expect(s.sent()).toHaveLength(1)
    expect(s.sent()[0]?.args).toMatchObject({ taskId: T, tabId: "tab-1", prompt: "Commit it", queue: true })
    expect(s.shown()).toMatchObject({ kind: "doing", queued: false })
  })

  test("is done when the branch has the commit, and says so until the files change again", async () => {
    const s = session()
    await commitNow(s.model, T)
    s.see({ tab: "running" })
    s.see({ tab: "running", head: "b", ahead: 2, files: 1 })
    expect(s.shown()).toMatchObject({ kind: "doing" })
    s.see({ tab: "running", head: "c", ahead: 3, files: 0 })
    expect(s.shown()).toEqual({ kind: "done" })
    s.see({ head: "c", ahead: 3, files: 1 })
    expect(s.shown()).toBeNull()
  })

  test("says nothing was committed, in the agent's own first sentence, when it stops without a commit", async () => {
    const s = session(
      {},
      heard([says("An older answer."), asks(), says("The **lint check** stopped it. It said:\n\nMore below.")]),
    )
    await commitNow(s.model, T)
    s.see({ tab: "running" })
    s.see({ tab: "idle" })
    jest.advanceTimersByTime(STILL_MS - 100)
    await flush()
    expect(s.shown()).toMatchObject({ kind: "doing" })
    jest.advanceTimersByTime(200)
    await flush()
    expect(s.shown()).toEqual({ kind: "failed", why: "The lint check stopped it.", tabId: "tab-1" })
    await commitNow(s.model, T)
    expect(s.sent()).toHaveLength(2)
    expect(s.shown()).toMatchObject({ kind: "doing" })
  })

  test.each([
    ["the agent was stopped", [asks(), says("I will commit them separately."), asks("[Request interrupted by user]")]],
    ["its last step is a command", [asks(), works("I will commit them separately.")]],
    ["you asked something else since", [asks(), says("The lint check stopped it."), asks("Why?"), says("Because.")]],
  ])("gives no reason when %s, rather than words about something else", async (_, messages) => {
    const s = session({}, heard(messages))
    await commitNow(s.model, T)
    s.see({ tab: "running" })
    s.see({ tab: "idle" })
    jest.advanceTimersByTime(STILL_MS)
    await flush()
    expect(s.shown()).toEqual({ kind: "failed", why: undefined, tabId: "tab-1" })
  })

  test("a page opened while the agent commits joins that commit: no second message, and the same end", async () => {
    const s = session({ tab: "running" }, heard([asks(), works()]))
    await joinCommit(s.model, T, "tab-1")
    expect(s.shown()).toMatchObject({ kind: "doing", queued: false })
    await commitNow(s.model, T)
    expect(s.sent()).toHaveLength(0)
    s.see({ head: "b", ahead: 2, files: 0 })
    expect(s.shown()).toEqual({ kind: "done" })
  })

  test("a press before the page has looked does not send a second message either", async () => {
    const s = session({ tab: "running" }, heard([asks(), works()]))
    await commitNow(s.model, T)
    expect(s.sent()).toHaveLength(0)
    expect(s.shown()).toMatchObject({ kind: "doing" })
  })

  test("a long commit is found on an older page of the chat", async () => {
    const s = session({ tab: "running" })
    const pages = [
      { history: { messages: [works(), works()] }, olderCursor: "older" },
      { history: { messages: [asks(), works()] }, olderCursor: null },
    ]
    const { request } = s.model.client
    s.model.client.request = ((op: string, args: Record<string, unknown>) =>
      op === "output.read" ? Promise.resolve(pages[args.cursor ? 1 : 0]) : request(op, args)) as typeof request
    await joinCommit(s.model, T, "tab-1")
    expect(s.shown()).toMatchObject({ kind: "doing" })
  })

  test("a commit waiting in the queue is joined too, and taking it out of the queue gives the button back", async () => {
    const queue = { items: [{ id: "q", tabId: "tab-1", text: COMMIT_ASK }] }
    const s = session({ tab: "running" }, { ...heard([asks("Fix the login"), works()]), "queue.list": queue })
    const opened = joinCommit(s.model, T, "tab-1")
    s.see({ tab: "running", queue: "1" })
    await joinCommit(s.model, T, "tab-1")
    expect(s.shown()).toMatchObject({ kind: "doing", queued: true })
    s.see({ tab: "running" })
    const left = joinCommit(s.model, T, "tab-1")
    for (let i = 0; i < 3; i++) {
      await flush()
      jest.advanceTimersByTime(3_000)
    }
    await Promise.all([opened, left])
    expect(s.shown()).toBeNull()
  })

  test("an agent busy with something else is not taken for a commit, and a press still waits its turn", async () => {
    const s = session({ tab: "running" }, heard([asks("Fix the login"), works()]))
    await commitNow(s.model, T)
    expect(s.sent()).toHaveLength(1)
  })

  test("a commit the list shows late still turns a failure into done", async () => {
    const s = session()
    await commitNow(s.model, T)
    s.see({ tab: "running" })
    s.see({})
    jest.advanceTimersByTime(STILL_MS + 100)
    await flush()
    expect(s.shown()).toMatchObject({ kind: "failed" })
    s.see({ head: "b", ahead: 2, files: 0 })
    expect(s.shown()).toEqual({ kind: "done" })
  })

  test("waits its turn behind a busy agent, and while the agent asks something", async () => {
    const s = session({ tab: "running" }, { "tab.send": { delivered: false, queued: true } })
    await commitNow(s.model, T)
    s.see({ tab: "running", queue: "2026-12-28T20:00:00Z/1" })
    expect(s.shown()).toMatchObject({ kind: "doing", queued: true })
    s.see({ tab: "idle", queue: "2026-12-28T20:00:00Z/1" })
    jest.advanceTimersByTime(UNSEEN_MS * 2)
    await flush()
    expect(s.shown()).toMatchObject({ kind: "doing", queued: false })
    s.see({ tab: "needs-input" })
    jest.advanceTimersByTime(UNSEEN_MS * 2)
    await flush()
    expect(s.shown()).toMatchObject({ kind: "doing", asks: true })
  })

  test("a message that did not reach the agent fails at once with the reason", async () => {
    const refused = session({}, { "tab.send": { delivered: false, reason: "no engine process" } })
    await commitNow(refused.model, T)
    expect(refused.shown()).toMatchObject({ kind: "failed", why: expect.stringContaining("no engine process") })
    const gone = session({}, { "tab.send": new BridgeRequestError("ENGINE_NOT_RUNNING", "x") })
    await commitNow(gone.model, T)
    expect(gone.shown()).toMatchObject({ kind: "failed", why: expect.stringMatching(/agent|engine/i) })
    const asking = session({}, { "tab.send": new BridgeRequestError("AWAITING_PERMISSION", "x") })
    await commitNow(asking.model, T)
    expect(asking.shown()).toMatchObject({ kind: "failed", why: "the agent is waiting for your answer" })
  })

  test("an agent that has not started yet is given longer before it counts as failed", async () => {
    const s = session()
    await commitNow(s.model, T)
    jest.advanceTimersByTime(STILL_MS + 100)
    await flush()
    expect(s.shown()).toMatchObject({ kind: "doing" })
    jest.advanceTimersByTime(UNSEEN_MS)
    await flush()
    expect(s.shown()).toMatchObject({ kind: "failed" })
  })
})

const FROM_AN_OLDER_ROVE =
  "Commit the uncommitted changes in this worktree. Review them with `git status` and `git diff`, split them into logical commits when they are unrelated, write each message in the style of this repo's recent `git log`, and do not push."

test("in the chat, a Commit press reads as one short line; other messages stay as written", () => {
  for (const text of [COMMIT_ASK, FROM_AN_OLDER_ROVE]) {
    expect(attached(text).text).toBe("Commit these changes")
    expect(quoteOf({ text })).toBe("Commit these changes")
  }
  expect(attached("Commit the login fix").text).toBe("Commit the login fix")
})
