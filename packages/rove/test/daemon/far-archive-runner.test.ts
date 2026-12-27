import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { MachinesPayload } from "@sma1lboy/rove-daemon/daemon/contracts/channels.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { FarArchiveRunner, type FarVerb } from "@sma1lboy/rove-daemon/daemon/tasks/far-archive-runner.ts"
import { afterEach, beforeEach, expect, test } from "vitest"
import { waitFor } from "./harness.ts"

type Reply = Awaited<ReturnType<FarVerb>>
const ok = (result: unknown) => ({ apiVersion: 1, ok: true, result }) as Reply
const no = (code: string) => ({ apiVersion: 1, ok: false, error: { code, message: code } }) as Reply

let dir: string
const runners: FarArchiveRunner[] = []
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rove-far-archive-"))
})
afterEach(async () => {
  for (const runner of runners.splice(0)) await runner.close()
  rmSync(dir, { recursive: true, force: true })
})

function far(opts: { check?: object[]; answer?: (verb: string, params: Record<string, unknown>) => unknown } = {}) {
  const archived = new Set<string>()
  const calls: string[] = []
  const bus = new DaemonEventBus()
  const tell = () =>
    bus.publish("machines", {
      ...bus.latest("machines"),
      machines: [],
      live: { activity: {}, changes: {}, tokens: {} },
      tasks: ["a", "kid", "b"].map((id) => ({
        id,
        ...(id === "kid" ? { parentTaskId: "a" } : {}),
        archived: archived.has(id),
        origin: { machineId: "far", hostLabel: "far" },
      })),
    } as unknown as MachinesPayload)
  tell()
  const call: FarVerb = async (_machine, verb, params) => {
    const ids = String(params["task-ids"] ?? params["task-id"]).split(",")
    calls.push(`${verb}${params["dry-run"] ? "?" : ""} ${ids.join(",")}${params.force ? " force" : ""}`)
    const custom = (await opts.answer?.(verb, params)) as Reply | undefined
    if (custom) return custom
    if (params["dry-run"])
      return ok({
        tasks: ids
          .flatMap((id) => (id === "a" ? ["kid", "a"] : [id]))
          .filter((id) => !archived.has(id))
          .map((id) => opts.check?.find((row) => (row as { taskId: string }).taskId === id) ?? { taskId: id, live: 0 }),
      })
    if (verb === "unarchive") {
      for (const id of String(params.only).split(",")) archived.delete(id)
      return ok({})
    }
    return ok({
      results: ids.map((id) => {
        const changed = id === "a" ? ["a", "kid"] : [id]
        for (const one of changed) archived.add(one)
        return { taskId: id, status: "archived", changed }
      }),
    })
  }
  const start = () => {
    const runner = new FarArchiveRunner({
      bus,
      call,
      path: join(dir, "far.json"),
      askGapMs: 5,
      askForMs: 40,
      settleMs: 60_000,
    })
    runners.push(runner)
    return runner
  }
  const shown = () => bus.latest("machines")?.archives ?? { over: {}, problems: [] }
  return { archived, calls, tell, start, shown }
}

const job = (taskIds: string[], more = {}) => ({ id: "j", machine: "far", taskIds, ...more })

test("rows count as archived from the submit until that computer's own list says so", async () => {
  const gate = Promise.withResolvers<void>()
  const { calls, start, shown, tell } = far({ answer: () => gate.promise })
  const runner = start()
  await runner.submit(job(["a", "b"]))
  expect(shown().over).toEqual({ a: true, kid: true, b: true })
  gate.resolve()
  expect(await waitFor(() => calls.length === 2)).toBe(true)
  await runner.submit(job(["a", "b"]))
  expect(calls).toEqual(["archive? a,b", "archive a,b"])
  expect(shown().over.a).toBe(true)
  expect(
    await waitFor(() => {
      tell()
      return Object.keys(shown().over).length === 0
    }),
  ).toBe(true)
})

test("a busy session is never sent, and the idle one beside it still goes", async () => {
  const { archived, calls, start, shown } = far({ check: [{ taskId: "kid", live: 1, blocked: "background" }] })
  const runner = start()
  await runner.submit(job(["a", "b"]))
  expect(await waitFor(() => shown().problems.length === 1)).toBe(true)
  expect(calls).toEqual(["archive? a,b", "archive b"])
  expect([...archived]).toEqual(["b"])
  expect(shown().over).toEqual({ b: true })
  expect(shown().problems[0]?.refused).toEqual([
    { taskId: "a", rows: [{ taskId: "kid", live: 1, blocked: "background" }] },
  ])
  await runner.seen("j")
  expect(shown().problems).toEqual([])
})

test("a session that turned busy after the check comes back instead of being forced", async () => {
  const { calls, start, shown } = far({
    answer: (_verb, params) =>
      params["dry-run"] ? undefined : ok({ results: [{ taskId: "b", status: "failed", code: "TASK_BUSY" }] }),
  })
  await start().submit(job(["b"]))
  expect(await waitFor(() => shown().problems.length === 1)).toBe(true)
  expect(shown().problems[0]?.refused).toEqual([{ taskId: "b", rows: [] }])
  expect(calls).toEqual(["archive? b", "archive b"])
})

test("an offline computer brings the row back with the reason", async () => {
  const { start, shown } = far({ answer: () => no("MACHINE_UNREACHABLE") })
  await start().submit(job(["b"]))
  expect(await waitFor(() => shown().problems.length === 1)).toBe(true)
  expect(shown().over).toEqual({})
  expect(shown().problems[0]?.failed).toEqual([
    { taskId: "b", error: "MACHINE_UNREACHABLE", code: "MACHINE_UNREACHABLE" },
  ])
})

test.each([true, false])(
  "an answer lost on the way is looked up, not sent again (it happened: %s)",
  async (happened) => {
    const world = far({
      answer: (verb, params) => {
        if (verb !== "archive" || params["dry-run"]) return undefined
        if (happened) world.archived.add("b")
        return no("MACHINE_NO_ANSWER")
      },
    })
    await world.start().submit(job(["b"]))
    if (happened) {
      expect(await waitFor(() => world.calls.length === 3)).toBe(true)
      expect(world.shown()).toEqual({ over: { b: true }, problems: [] })
    } else {
      expect(await waitFor(() => world.shown().problems.length === 1)).toBe(true)
      expect(world.shown().problems[0]?.failed[0]?.code).toBe("NOT_ARCHIVED")
    }
    expect(world.calls.filter((call) => call === "archive b")).toHaveLength(1)
  },
)

test("undo before anything was sent sends nothing; undo while it is being archived restores it", async () => {
  for (const held of ["check", "archive"]) {
    const gate = Promise.withResolvers<void>()
    const { archived, calls, start, shown } = far({
      answer: (_verb, params) => ((held === "check") === (params["dry-run"] === true) ? gate.promise : undefined),
    })
    const runner = start()
    await runner.submit(job(["b"], { id: held }))
    const at = held === "check" ? 1 : 2
    expect(await waitFor(() => calls.length === at)).toBe(true)
    await runner.undo(held)
    expect(shown().over).toEqual({ b: false })
    gate.resolve()
    expect(await waitFor(() => Object.keys(shown().over).length === 0)).toBe(true)
    expect(calls).toEqual(held === "check" ? ["archive? b"] : ["archive? b", "archive b", "unarchive b"])
    expect([...archived]).toEqual([])
  }
})

test("undo after it finished restores just what that archive took away", async () => {
  const { archived, calls, start } = far()
  archived.add("kid")
  const runner = start()
  await runner.submit(job(["b"]))
  expect(await waitFor(() => archived.has("b"))).toBe(true)
  await runner.undo("j")
  expect(await waitFor(() => !archived.has("b"))).toBe(true)
  await runner.undo("j")
  expect(calls.filter((call) => call.startsWith("unarchive"))).toHaveLength(1)
  expect([...archived]).toEqual(["kid"])
  await expect(runner.undo("gone")).rejects.toThrow("UNKNOWN_ARCHIVE")
})

test("a restarted daemon goes on with what was not sent, and looks up what was", async () => {
  for (const held of ["check", "archive"]) {
    const world = far({
      answer: (_verb, params) => {
        const now = (held === "check") === (params["dry-run"] === true)
        if (!now || world.calls.length > (held === "check" ? 1 : 2)) return undefined
        if (held === "archive") world.archived.add("b")
        return new Promise(() => {})
      },
    })
    const before = world.start()
    await before.submit(job(["b"], { id: held }))
    expect(await waitFor(() => world.calls.length === (held === "check" ? 1 : 2))).toBe(true)
    await before.close()
    world.start().resume()
    expect(world.shown().over).toEqual({ b: true })
    expect(await waitFor(() => world.calls.length === 3)).toBe(true)
    expect(await waitFor(() => world.archived.has("b"))).toBe(true)
    expect(world.calls.filter((call) => call === "archive b")).toHaveLength(1)
  }
})
