import { describe, expect, test } from "bun:test"
import { taskOpDeps } from "../src/ops/tasks/tasks-shared.ts"
import { T, isolateTaskOpDeps, refused, run } from "./task-ops-harness.ts"

isolateTaskOpDeps()

describe("task.scheduleStart", () => {
  test("forwards the time and the first message as one daemon call", async () => {
    const at = "2026-11-07T01:30:00.000Z"
    const { calls } = await run("task.scheduleStart", { taskId: T, at, prompt: "fix it" })
    expect(calls).toEqual([{ rpc: "task.scheduleStart", payload: { taskId: T, at, prompt: "fix it" } }])
  })

  test("a time that is not a date, or an empty message, never reaches the daemon", async () => {
    await refused("task.scheduleStart", { taskId: T, at: "tomorrow", prompt: "x" })
    await refused("task.scheduleStart", { taskId: T, at: "2026-11-07T01:30:00Z", prompt: "  " })
  })
})

describe("Later records a pending start: nothing is created until its time", () => {
  const at = "2026-11-07T01:30:00.000Z"

  test("task.spawn records the add it will run, its flags as given and the prompt apart", async () => {
    const { calls, result } = await run(
      "task.spawn",
      { repo: "/w/app", engine: "claude", scheduleAt: at, schedulePrompt: "fix it" },
      { "pendingStart.add": { id: "P1" } },
    )
    expect(calls.filter((c) => !("verb" in c && c.verb === "engine-list"))).toEqual([
      {
        rpc: "pendingStart.add",
        payload: {
          at,
          prompt: "fix it",
          title: "fix it",
          repo: "/w/app",
          create: { via: "add", params: { repo: "/w/app", command: "claude" } },
        },
      },
    ])
    expect(result).toEqual({ taskIds: [], pendingStartId: "P1" })
  })

  test("task.openCheckout records the session and opens nothing now", async () => {
    taskOpDeps.validateRepoPath = () => null
    const { calls } = await run(
      "task.openCheckout",
      { repo: "/w/app", scheduleAt: at, schedulePrompt: "fix it" },
      { "pendingStart.add": { id: "P1" } },
    )
    expect(calls.map((c) => ("rpc" in c ? c.rpc : c.verb))).toEqual(["pendingStart.add"])
    expect(calls[0]).toMatchObject({ payload: { create: { via: "dir", dir: "/w/app", project: true } } })
  })

  test("a bad time, an empty message, or a prompt beside it records nothing", async () => {
    await refused("task.spawn", { repo: "/w/app", scheduleAt: "tomorrow", schedulePrompt: "x" })
    await refused("task.spawn", { repo: "/w/app", scheduleAt: at, schedulePrompt: "  " })
    await refused("task.spawn", { repo: "/w/app", scheduleAt: at, schedulePrompt: "x", prompt: "now" })
  })

  test("the pending list and a cancel go to the daemon by id", async () => {
    const { calls } = await run("pendingStart.cancel", { id: "P1" })
    expect(calls).toEqual([{ rpc: "pendingStart.cancel", payload: { id: "P1" } }])
  })
})

describe("task.resumeQuota", () => {
  test("continues the named task now", async () => {
    const { calls } = await run("task.resumeQuota", { taskId: T })
    expect(calls).toEqual([{ rpc: "task.resumeQuota", payload: { taskId: T } }])
  })
})

describe("task.resumeInterrupted", () => {
  test("continues one tab, or everything when no session is named", async () => {
    const one = await run("task.resumeInterrupted", { taskId: T, tabId: "tab-2" })
    expect(one.calls).toEqual([{ verb: "interrupted-resume", argv: [`--task-id=${T}`, "--tab=tab-2"] }])
    const all = await run("task.resumeInterrupted", {})
    expect(all.calls).toEqual([{ verb: "interrupted-resume", argv: ["--all"] }])
    await refused("task.resumeInterrupted", { taskId: T })
  })
})

describe("a background start returns at once with a launch the daemon runs", () => {
  test("a new sandbox records the add with its flags, the prompt apart, and creates nothing now", async () => {
    const { calls, result } = await run(
      "task.spawn",
      { repo: "o/app", sandbox: "e2b", background: true, prompt: "fix it" },
      { "pendingStart.add": { id: "L1" } },
    )
    expect(calls).toEqual([
      {
        rpc: "pendingStart.add",
        payload: {
          at: expect.any(String),
          prompt: "fix it",
          title: "fix it",
          repo: "o/app",
          launch: true,
          create: { via: "add", params: { repo: "o/app", sandbox: "e2b" } },
        },
      },
    ])
    expect(result).toEqual({ taskIds: [], pendingStartId: "L1" })
  })

  test("only a sandbox or a clone on another machine, with a prompt, goes to the background", async () => {
    await refused("task.spawn", { repo: "o/app", sandbox: "e2b", background: true })
    await refused("task.spawn", { repo: "/w/app", background: true, prompt: "x" })
  })
})

describe("a repo not on this computer is cloned by the daemon's launch, not before Start returns", () => {
  const dir = "/h/.rove/repos/github.com/o/lib"
  const clones = [{ url: "https://github.com/o/lib.git", dir }]

  test("task.spawn adds the clone's folder to the repos and records the clone on a launch", async () => {
    taskOpDeps.gh = async () => ({ ok: false, stdout: "" }) as never
    taskOpDeps.managedClone = () => ({ dir, ready: false })
    const { calls, result } = await run(
      "task.spawn",
      { repo: "/w/app", clones: ["o/lib"], prompt: "fix it" },
      { "pendingStart.add": { id: "L2" } },
    )
    expect(calls).toEqual([
      {
        rpc: "pendingStart.add",
        payload: {
          at: expect.any(String),
          prompt: "fix it",
          title: "fix it",
          repo: "/w/app",
          launch: true,
          create: { via: "add", params: { repo: ["/w/app", dir] } },
          clones,
        },
      },
    ])
    expect(result).toEqual({ taskIds: [], pendingStartId: "L2" })
  })

  test("task.openCheckout with only a repo to clone records a launch that opens the clone in place", async () => {
    taskOpDeps.gh = async () => ({ ok: false, stdout: "" }) as never
    taskOpDeps.managedClone = () => ({ dir, ready: false })
    taskOpDeps.preferredEngine = () => "claude"
    const { calls, result } = await run(
      "task.openCheckout",
      { clones: ["o/lib"], prompt: "fix it" },
      { "pendingStart.add": { id: "L3" } },
    )
    expect(calls).toEqual([
      {
        rpc: "pendingStart.add",
        payload: {
          at: expect.any(String),
          prompt: "fix it",
          title: "fix it",
          repo: "https://github.com/o/lib.git",
          create: { via: "dir", dir, project: true, vendor: "claude" },
          clones,
          launch: true,
        },
      },
    ])
    expect(result).toEqual({ pendingStartId: "L3" })
  })

  test("a clone cannot go to another machine, a sandbox or a Shell, and needs a prompt", async () => {
    taskOpDeps.gh = async () => ({ ok: false, stdout: "" }) as never
    taskOpDeps.managedClone = () => ({ dir, ready: false })
    await refused("task.spawn", { repo: "/w/app", clones: ["o/lib"], machine: "box", prompt: "x" })
    await refused("task.spawn", { repo: "/w/app", clones: ["o/lib"], shell: true })
    await refused("task.spawn", { repo: "/w/app", clones: ["o/lib"] })
    await refused("task.openCheckout", { clones: ["o/lib"] })
  })
})
