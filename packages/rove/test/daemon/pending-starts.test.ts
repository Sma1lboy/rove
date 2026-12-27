import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { DaemonTask } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { ApiParams } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { SCHEDULE_HANDLERS } from "@sma1lboy/rove-daemon/daemon/handlers/task/handlers-task-schedule.ts"
import {
  type ScheduledStartDeps,
  startScheduledStartRunner,
} from "@sma1lboy/rove-daemon/daemon/quota/scheduled-start.ts"
import { PendingStartsStore } from "@sma1lboy/rove-daemon/daemon/stores/pending-starts-store.ts"
import { describe, expect, it, vi } from "vitest"

const NOW = Date.parse("2026-11-11T09:00:00.000Z")
const later = { at: "2026-11-11T08:00:00.000Z", prompt: "nightly sweep", title: "nightly sweep", repo: "/w/app" }

function harness(store: PendingStartsStore, invoke: (verb: string, params: ApiParams) => unknown) {
  const calls: string[] = []
  const deps: ScheduledStartDeps = {
    orch: {
      listTasks: () => [],
      getTask: () => undefined,
      setScheduledStart: async () => {},
      setPrompt: async (id, p) => void calls.push(`prompt:${id}:${p}`),
      ensureProject: async (repo) => repo,
      openDirectoryTask: async (input) => {
        calls.push(`openDir:${input.dir}:${input.title}`)
        return { id: "d1" } as DaemonTask
      },
    },
    runtime: {
      startTaskSessionWithPrompt: async (_link, id, p) => {
        calls.push(`start:${id}:${p}`)
        return { started: true }
      },
      openSandbox: async (_provider, onProgress) => {
        onProgress("installing Rove")
        calls.push("open")
        return "e2b-1"
      },
      ownSandbox: async (alias, added) => void calls.push(`own:${alias}:${JSON.stringify(added)}`),
      closeSandbox: async (alias) => void calls.push(`close:${alias}`),
    },
    link: {} as never,
    pending: store,
    invoke: async (verb, params) => {
      calls.push(`${verb}:${JSON.stringify(params)}`)
      return invoke(verb, params) as never
    },
  }
  return { deps, calls }
}

async function tickAt(deps: ScheduledStartDeps, now: number): Promise<void> {
  const stop = startScheduledStartRunner(deps, 60_000, () => now)
  await stop()
}

const home = () => join(mkdtempSync(join(tmpdir(), "rove-pending-")), "pending-starts.json")

describe("pending starts", () => {
  it("are kept on disk, and one that came due while the daemon was down runs on its first tick", async () => {
    const path = home()
    const before = new PendingStartsStore(path)
    await before.init()
    await before.add({ ...later, create: { via: "add", params: { repo: "/w/app", command: "claude" } } })

    const after = new PendingStartsStore(path)
    await after.init()
    const { deps, calls } = harness(after, () => ({ ok: true, result: {} }))
    await tickAt(deps, NOW)

    expect(calls).toEqual([`add:${JSON.stringify({ repo: "/w/app", command: "claude", prompt: "nightly sweep" })}`])
    expect(after.list()).toEqual([])
  })

  it("create nothing before their time", async () => {
    const store = new PendingStartsStore(home())
    await store.init()
    await store.add({ ...later, at: "2026-11-11T10:00:00.000Z", create: { via: "add", params: { repo: "/w/app" } } })
    const { deps, calls } = harness(store, () => ({ ok: true, result: {} }))
    await tickAt(deps, NOW)
    expect(calls).toEqual([])
    expect(store.list()).toHaveLength(1)
  })

  it("stay listed with the error when the start fails, and are not tried again", async () => {
    const store = new PendingStartsStore(home())
    await store.init()
    await store.add({ ...later, create: { via: "add", params: { repo: "/w/app" } } })
    const refused = { ok: false, error: { code: "NOT_A_REPO", message: "gone" } }
    const { deps, calls } = harness(store, () => refused)
    await tickAt(deps, NOW)
    await tickAt(deps, NOW)
    expect(calls).toHaveLength(1)
    expect(store.list()).toMatchObject([{ error: "NOT_A_REPO: gone" }])
  })

  it("with only files attached list under the usual new-session name, which the session itself is not given", async () => {
    const store = new PendingStartsStore(home())
    await store.init()
    await store.add({ ...later, title: "", create: { via: "dir", dir: "/w/app", project: true } })

    const list = SCHEDULE_HANDLERS.find((handler) => handler.name === "pendingStart.list")
    const ctx = { pendingStarts: store, runtime: { placeholderTaskTitle: "(new task)" } }
    expect(await list?.handle({}, ctx as never)).toMatchObject({ starts: [{ title: "(new task)" }] })

    const { deps, calls } = harness(store, () => ({ ok: true, result: {} }))
    await tickAt(deps, NOW)
    expect(calls[0]).toBe("openDir:/w/app:undefined")
  })

  it("open a project's own checkout as a session with the prompt", async () => {
    const store = new PendingStartsStore(home())
    await store.init()
    await store.add({ ...later, create: { via: "dir", dir: "/w/app", project: true } })
    const { deps, calls } = harness(store, () => ({ ok: true }))
    await tickAt(deps, NOW)
    expect(calls).toEqual(["openDir:/w/app:nightly sweep", "prompt:d1:nightly sweep", "start:d1:nightly sweep"])
  })

  const launch = {
    ...later,
    launch: true as const,
    create: { via: "add" as const, params: { repo: "o/app", sandbox: "e2b" } },
  }

  it("a sandbox launch opens the sandbox, clones into it with the prompt, and leaves the task it made", async () => {
    const store = new PendingStartsStore(home())
    await store.init()
    const added = await store.add(launch)
    const { deps, calls } = harness(store, () => ({ ok: true, result: { taskId: "T1" } }))
    await tickAt(deps, NOW)
    expect(calls).toEqual([
      "open",
      `add:${JSON.stringify({ repo: "o/app", "workspace-on": "e2b-1", clone: true, prompt: "nightly sweep" })}`,
      `own:e2b-1:${JSON.stringify({ taskId: "T1" })}`,
    ])
    expect(store.list()).toEqual([])
    expect(store.started.get(added.id)).toBe("T1")
  })

  it("a failed launch closes its sandbox and stays with the error until Retry runs it again", async () => {
    const store = new PendingStartsStore(home())
    await store.init()
    const added = await store.add(launch)
    let answer: unknown = { ok: false, error: { code: "CLONE_FAILED", message: "no such repo" } }
    const { deps, calls } = harness(store, () => answer)
    await tickAt(deps, NOW)
    expect(calls.slice(-1)).toEqual(["close:e2b-1"])
    expect(store.listed()).toMatchObject([{ error: "CLONE_FAILED: no such repo", running: false }])
    expect(store.list()[0]).not.toHaveProperty("sandbox")

    answer = { ok: true, result: { taskId: "T2" } }
    await store.retry(added.id)
    await vi.waitFor(() => expect(store.list()).toEqual([]))
    expect(store.started.get(added.id)).toBe("T2")
  })

  it("starts each launch at once while another is still running, and Remove undoes what a running one made", async () => {
    const store = new PendingStartsStore(home())
    await store.init()
    const gates: Array<() => void> = []
    const { deps, calls } = harness(store, (verb) =>
      verb === "add"
        ? new Promise((done) => gates.push(() => done({ ok: true, result: { taskId: "T3" } })))
        : { ok: true },
    )
    const stop = startScheduledStartRunner(deps, 60_000, () => NOW)
    const first = await store.add(launch)
    await store.add({ ...launch, title: "second" })
    await vi.waitFor(() => expect(gates).toHaveLength(2))
    expect(store.listed().map((s) => s.running)).toEqual([true, true])

    const cancel = SCHEDULE_HANDLERS.find((h) => h.name === "pendingStart.cancel")
    await cancel?.handle({ id: first.id }, { pendingStarts: store, runtime: deps.runtime } as never)
    for (const open of gates) open()
    await vi.waitFor(() => expect(store.list()).toEqual([]))
    await stop()
    expect(calls).toContain(`delete:${JSON.stringify({ "task-id": "T3", force: true, wait: true })}`)
    expect(calls).toContain("close:e2b-1")
    expect(store.started.has(first.id)).toBe(false)
  })

  const cloneLaunch = {
    ...later,
    repo: "o/lib",
    launch: true as const,
    clones: [{ url: "https://github.com/o/lib.git", dir: "/h/.rove/repos/github.com/o/lib" }],
    create: { via: "add" as const, params: { repo: "/h/.rove/repos/github.com/o/lib" } },
  }

  it("a launch with a repo to clone clones it here first, then adds the session with the prompt", async () => {
    const store = new PendingStartsStore(home())
    await store.init()
    const { deps, calls } = harness(store, () => ({ ok: true, result: { taskId: "T4" } }))
    const gate = Promise.withResolvers<void>()
    const runtime = {
      ...deps.runtime,
      cloneRepo: async (url: string, dir: string, onProgress: (line: string) => void) => {
        onProgress("Receiving objects:  40%")
        calls.push(`clone:${url}:${dir}`)
        await gate.promise
        return {}
      },
    }
    const stop = startScheduledStartRunner({ ...deps, runtime }, 60_000, () => NOW)
    const added = await store.add(cloneLaunch)
    await vi.waitFor(() => expect(store.listed()[0]?.progress).toBeDefined())
    const seen = store.listed()[0]?.progress
    gate.resolve()
    await vi.waitFor(() => expect(store.list()).toEqual([]))
    await stop()
    expect(seen).toBe("Receiving objects:  40%")
    expect(calls).toEqual([
      "clone:https://github.com/o/lib.git:/h/.rove/repos/github.com/o/lib",
      `add:${JSON.stringify({ repo: "/h/.rove/repos/github.com/o/lib", prompt: "nightly sweep" })}`,
    ])
    expect(store.started.get(added.id)).toBe("T4")
  })

  it("a failed clone keeps git's output with the error and adds nothing; Remove mid-clone stops the clone", async () => {
    const store = new PendingStartsStore(home())
    await store.init()
    const { deps, calls } = harness(store, () => ({ ok: true, result: { taskId: "T5" } }))
    const runtime = {
      ...deps.runtime,
      cloneRepo: async (url: string, _dir: string, _p: (line: string) => void, signal: AbortSignal) => {
        if (url.includes("missing")) return { error: "fatal: repository not found", output: "remote: Not Found" }
        await new Promise((done) => signal.addEventListener("abort", done))
        calls.push("aborted")
        return { error: "aborted" }
      },
    }
    const stop = startScheduledStartRunner({ ...deps, runtime }, 60_000, () => NOW)
    await store.add({ ...cloneLaunch, clones: [{ url: "https://github.com/o/missing.git", dir: "/h/m" }] })
    const slow = await store.add({ ...cloneLaunch, title: "slow" })
    await vi.waitFor(() => expect(store.list().find((s) => s.error)).toBeDefined())
    const cancel = SCHEDULE_HANDLERS.find((h) => h.name === "pendingStart.cancel")
    await cancel?.handle({ id: slow.id }, { pendingStarts: store, runtime } as never)
    await vi.waitFor(() => expect(calls).toContain("aborted"))
    await stop()
    expect(store.list().map((s) => s.error)).toEqual(["CLONE_FAILED: remote: Not Found"])
    expect(calls.filter((c) => c.startsWith("add:"))).toEqual([])
  })

  it("a launch can compare several engines; a Later start still cannot", async () => {
    const store = new PendingStartsStore(home())
    await store.init()
    const add = SCHEDULE_HANDLERS.find((h) => h.name === "pendingStart.add")
    const create = { via: "add", params: { repo: "/w/app", agents: "claude:1,codex:1" } }
    const ctx = { pendingStarts: store } as never
    await expect(add?.handle({ ...later, create, launch: true }, ctx)).resolves.toMatchObject({
      id: expect.any(String),
    })
    await expect(add?.handle({ ...later, create }, ctx)).rejects.toThrow("agents")
  })
})
