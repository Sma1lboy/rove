import { forwardVerb } from "@sma1lboy/rove-core/machines/forward.ts"
import { RoveDaemonClient, RpcTimeoutError } from "@sma1lboy/rove-daemon/client/index.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const box = { alias: "box", host: "box", auth: { kind: "key" as const } }
const run = (verb: string) => forwardVerb(box, verb, { "task-id": "t1" }, "unused")

function answers(reply: (name: string, verb: string) => unknown) {
  const sent: string[] = []
  vi.spyOn(RoveDaemonClient.prototype, "request").mockImplementation(async (name, payload) => {
    const verb = (payload as { verb?: string }).verb ?? ""
    sent.push(verb || name)
    return reply(name, verb) as never
  })
  return sent
}

beforeEach(() => {
  vi.spyOn(RoveDaemonClient.prototype, "connect").mockResolvedValue(undefined as never)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it.each(["BAD_VERB", "UNKNOWN_VERB"])("a computer that answers %s runs too old a Rove", async (code) => {
  answers(() => ({ ok: false, error: { code, message: "unknown verb" } }))
  for (const verb of ["update", "archive", "delete", "sync", "send", "interrupt", "worktree-diff"])
    expect(await run(verb)).toMatchObject({ ok: false, error: { code: "MACHINE_VERSION_SKEW", machine: "box" } })
})

it("a computer whose deliveries still need a task id is too old, not a caller's mistake", async () => {
  const refusals: { params: Record<string, string>; code: string; message: string }[] = [
    { params: {}, code: "MISSING_FLAG", message: '--task-id is required for "deliveries"' },
    { params: { "since-days": "1" }, code: "BAD_FLAG", message: 'unknown flag --since-days for "deliveries"' },
  ]
  for (const { params, code, message } of refusals) {
    answers(() => ({ ok: false, error: { code, message } }))
    expect(await forwardVerb(box, "deliveries", params, "unused")).toMatchObject({
      ok: false,
      error: { code: "MACHINE_VERSION_SKEW", machine: "box" },
    })
  }
  answers(() => ({ ok: false, error: { code: "BAD_FLAG", message: 'unknown flag --since for "deliveries"' } }))
  expect(await forwardVerb(box, "deliveries", { since: "1" }, "unused")).toMatchObject({ error: { code: "BAD_FLAG" } })
})

it("a computer too old to push is never asked to merge instead", async () => {
  const sent = answers((_name, verb) =>
    verb === "publish" ? { ok: false, error: { code: "UNKNOWN_VERB", message: "?" } } : { ok: true, result: {} },
  )
  expect(await run("land")).toMatchObject({ ok: false, error: { code: "MACHINE_VERSION_SKEW" } })
  expect(sent).toEqual(["publish"])
})

it("a push whose other repositories could not be read back says so", async () => {
  answers((name) => {
    if (name === "task.get") throw new Error("daemon connection closed")
    return { ok: true, result: { branch: "feat", pushed: true, pr: null } }
  })
  for (const verb of ["land", "publish"])
    expect(await run(verb)).toMatchObject({ ok: true, result: { pushed: true, othersUnread: true } })
})

it("a computer that stops answering ends the wait, and a slow one that still answers does not", async () => {
  vi.useFakeTimers()
  let alive = false
  let finish: (value: unknown) => void = () => {}
  answers((name) => {
    if (name !== "hello")
      return new Promise((resolve) => {
        finish = resolve
      })
    if (!alive) throw new RpcTimeoutError("hello", 1)
    return {}
  })
  const stuck = run("update")
  await vi.advanceTimersByTimeAsync(16_000)
  expect(await stuck).toMatchObject({ ok: false, error: { code: "MACHINE_NO_ANSWER" } })

  alive = true
  const slow = run("update")
  await vi.advanceTimersByTimeAsync(120_000)
  finish({ ok: true, result: { done: true } })
  expect(await slow).toMatchObject({ ok: true, result: { done: true } })
})
