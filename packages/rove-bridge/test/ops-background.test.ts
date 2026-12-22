import { describe, expect, test } from "bun:test"
import { type Holder, parseLsof } from "@sma1lboy/rove-core/engine/session/background-running.ts"
import type { BackgroundCommand } from "@sma1lboy/rove-core/types/engine.ts"
import { type BackgroundDeps, backgroundOps } from "../src/ops/session/background.ts"
import { T, fakeApi } from "./task-ops-harness.ts"

const NOW = Date.parse("2026-01-01T01:00:00Z")
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString()
const cmd = (id: string, more: Partial<BackgroundCommand> = {}): BackgroundCommand => ({
  id,
  command: `run ${id}`,
  outputPath: `/tmp/claude/tasks/${id}.output`,
  startedAt: ago(30),
  status: "running",
  ...more,
})

function harness(commands: BackgroundCommand[], held: Record<string, Holder[]> | null, groups = new Set<number>()) {
  const signals: Array<[number, string | number]> = []
  const deps: BackgroundDeps = {
    commands: async () => commands,
    holders: async () => (held ? new Map(Object.entries(held).map(([id, h]) => [cmd(id).outputPath, h])) : null),
    mtime: async () => NOW - 60_000,
    tail: async (path) => ({ text: `tail of ${path}`, truncated: false }),
    signal(pgid, signal) {
      signals.push([pgid, signal])
      if (signal === "SIGTERM" || signal === "SIGKILL") groups.delete(pgid)
      return groups.has(pgid)
    },
    sleep: async () => {},
    now: () => NOW,
    ownGroup: 1,
  }
  const ops = backgroundOps(deps)
  const { api } = fakeApi()
  const call = (op: string, args: Record<string, unknown> = {}) =>
    ops[op]?.run({ taskId: T, ...args }, { api }) as Promise<Record<string, unknown>>
  return { call, signals }
}

describe("background.list", () => {
  test("lists what is running and what ended in the last ten minutes, and drops the rest", async () => {
    const h = harness(
      [
        cmd("old", { status: "completed", exitCode: 0, endedAt: ago(20) }),
        cmd("done", { status: "failed", exitCode: 2, endedAt: ago(3) }),
        cmd("live"),
        cmd("dead"),
      ],
      { live: [{ pid: 10, pgid: 10, ppid: 5 }] },
    )
    const res = (await h.call("background.list")) as { commands: Array<Record<string, unknown>> }
    expect(res.commands.map((c) => [c.id, c.status, c.exitCode])).toEqual([
      ["done", "failed", 2],
      ["live", "running", undefined],
      ["dead", "ended", undefined],
    ])
  })

  test("trusts the transcript when the machine has no lsof", async () => {
    const res = (await harness([cmd("live")], null).call("background.list")) as { commands: unknown[] }
    expect(res.commands).toMatchObject([{ id: "live", status: "running" }])
  })
})

describe("background.output", () => {
  test("reads the file the engine named, never a path from the caller", async () => {
    const h = harness([cmd("live")], {})
    expect(await h.call("background.output", { id: "live" })).toEqual({
      text: "tail of /tmp/claude/tasks/live.output",
      truncated: false,
    })
    await expect(h.call("background.output", { id: "../../etc/passwd" })).rejects.toMatchObject({ code: "BAD_ARGS" })
    await expect(h.call("background.output", { id: "nope" })).rejects.toMatchObject({ code: "NOT_FOUND" })
  })
})

describe("background.stop", () => {
  test("signals the shell's process group, not the engine that also holds the file", async () => {
    const h = harness(
      [cmd("live")],
      {
        live: [
          { pid: 5, pgid: 5, ppid: 2 },
          { pid: 10, pgid: 10, ppid: 5 },
          { pid: 11, pgid: 10, ppid: 10 },
        ],
      },
      new Set([10]),
    )
    await h.call("background.stop", { id: "live" })
    expect(h.signals).toEqual([
      [10, "SIGTERM"],
      [10, 0],
    ])
    const res = (await h.call("background.list")) as { commands: unknown[] }
    expect(res.commands).toMatchObject([{ id: "live", status: "running" }])
  })

  test("refuses when nothing holds the output file any more", async () => {
    await expect(harness([cmd("live")], {}).call("background.stop", { id: "live" })).rejects.toMatchObject({
      code: "NOT_RUNNING",
    })
  })
})

test("parseLsof groups holders by file", () => {
  expect(parseLsof("p10\ng10\nR5\nf1\nn/a.output\nf2\nn/a.output\np11\ng10\nR10\nf1\nn/a.output\n")).toEqual(
    new Map([
      [
        "/a.output",
        [
          { pid: 10, pgid: 10, ppid: 5 },
          { pid: 11, pgid: 10, ppid: 10 },
        ],
      ],
    ]),
  )
})
