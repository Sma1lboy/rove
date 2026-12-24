import { afterEach, describe, expect, test } from "bun:test"
import type { ApiParams } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { createBridgeApi } from "../src/ops/api.ts"
import { FakePty, connect, fakeOps, start, stopServers } from "./server-harness.ts"

afterEach(stopServers)

describe("a task on another machine", () => {
  test("its terminal attaches through that machine's PTY host; input, resize and detach follow the stream", async () => {
    const far = new FakePty()
    const opened: string[] = []
    const h = start({
      ops: {
        ...fakeOps(),
        machineOf: (id) => (id === "T1" ? "mac" : undefined),
        worktreeOf: async () => "/Users/me/wt",
      },
      openMachinePty: async (alias) => {
        opened.push(alias)
        return far
      },
    })
    const c = await connect(h.url, { Authorization: `Bearer ${"t".repeat(43)}` })
    const attached = await c.call("term.attach", { taskId: "T1", tabId: "tab-1" })
    expect(attached.ok).toBe(true)
    await c.call("term.input", { stream: "T1::tab-1", data: "ls\r" })
    await c.call("term.resize", { stream: "T1::tab-1", cols: 100, rows: 30 })
    await c.call("term.detach", { stream: "T1::tab-1" })
    expect(opened).toEqual(["mac"])
    expect(far.calls.map(([name]) => name)).toEqual(["pty.list", "pty.open", "pty.write", "pty.resize", "pty.detach"])
    expect(far.calls[1]?.[1]).toMatchObject({ key: "T1::tab-1", cwd: "/Users/me/wt" })
    expect(h.pty.calls).toEqual([])
  })

  test("a tab with no session there is reopened on that machine before it attaches", async () => {
    const far = new FakePty()
    far.sessions = []
    const revived: string[] = []
    const h = start({
      ops: {
        ...fakeOps(),
        machineOf: () => "mac",
        worktreeOf: async () => "/Users/me/wt",
        reviveTab: async (taskId: string, tabId: string) => {
          revived.push(`${taskId}::${tabId}`)
          far.sessions = [{ key: `${taskId}::${tabId}`, alive: true }]
          return { revived: true, resumed: true }
        },
      },
      openMachinePty: async () => far,
    })
    const c = await connect(h.url, { Authorization: `Bearer ${"t".repeat(43)}` })
    expect((await c.call("term.attach", { taskId: "T1", tabId: "tab-1" })).result).toMatchObject({ alive: true })
    expect(revived).toEqual(["T1::tab-1"])
  })

  test("a machine the bridge cannot reach refuses the attach, and the next attach tries again", async () => {
    let tries = 0
    const h = start({
      ops: { ...fakeOps(), machineOf: () => "mac" },
      openMachinePty: async () => {
        tries++
        throw Object.assign(new Error('machine "mac" did not answer'), { code: "MACHINE_UNREACHABLE" })
      },
    })
    const c = await connect(h.url, { Authorization: `Bearer ${"t".repeat(43)}` })
    expect((await c.call("term.attach", { taskId: "T1", tabId: "tab-1" })).ok).toBe(false)
    expect((await c.call("term.attach", { taskId: "T1", tabId: "tab-1" })).ok).toBe(false)
    expect(tries).toBe(2)
  })
})

describe("verbs for a task on another machine", () => {
  const client = {
    request: async () => {
      throw new Error("the local daemon must not be asked")
    },
  } as never

  test("run inside that machine's daemon with the argv as params", async () => {
    const forwarded: Array<[string, string, ApiParams]> = []
    const api = createBridgeApi(client, {
      machineOf: (id) => (id === "far" ? "mac" : undefined),
      forward: async (alias, verb, params) => {
        forwarded.push([alias, verb, params])
        return { apiVersion: 1, ok: true, result: { files: ["a.ts"] } } as never
      },
    })
    expect(
      await api.verb<{ files: string[] }>("worktree-diff-file", [
        "--task-id",
        "far",
        "--path",
        "a.ts",
        "--scope",
        "working",
      ]),
    ).toEqual({
      files: ["a.ts"],
    })
    expect(forwarded).toEqual([["mac", "worktree-diff-file", { "task-id": "far", path: "a.ts", scope: "working" }]])
    expect(api.machineOf?.("far")).toBe("mac")
  })

  test("a message keeps its key on the way there, so that machine can tell a repeat from a new one", async () => {
    const keys: (string | undefined)[] = []
    const api = createBridgeApi(client, {
      machineOf: () => "mac",
      forward: async (_alias, _verb, _params, { once }) => {
        keys.push(once)
        return { apiVersion: 1, ok: true, result: { delivered: true } } as never
      },
    })
    await api.verb("send", ["--task-id=far", "--prompt=hi"], undefined, "k1")
    expect(keys).toEqual(["k1"])
  })

  test("a link that drops before the answer leaves the message unknown, so it keeps its key", async () => {
    const api = createBridgeApi(client, {
      machineOf: () => "mac",
      forward: async () =>
        ({ apiVersion: 1, ok: false, error: { code: "MACHINE_NO_ANSWER", message: "lost" } }) as never,
    })
    const send = api.verb("send", ["--task-id=far", "--prompt=hi"], undefined, "k1")
    await expect(send).rejects.toMatchObject({ code: "UNCONFIRMED", detail: undefined })
  })

  test("a verb aimed at a machine by name runs there with no task id to route by", async () => {
    const forwarded: string[] = []
    const api = createBridgeApi(client, {
      machineOf: () => undefined,
      forward: async (alias, verb) => {
        forwarded.push(`${alias}:${verb}`)
        return { apiVersion: 1, ok: true, result: { taskId: "N1" } } as never
      },
    })
    expect(await api.verb<{ taskId: string }>("add", ["--repo", "/Users/me/app"], "mac")).toEqual({ taskId: "N1" })
    expect(forwarded).toEqual(["mac:add"])
  })

  test("a refusal there keeps its code", async () => {
    const api = createBridgeApi(client, {
      machineOf: () => "mac",
      forward: async () =>
        ({
          apiVersion: 1,
          ok: false,
          error: { code: "NO_WORKTREE", message: "task far has no worktree yet" },
        }) as never,
    })
    await expect(api.verb("worktree-files", ["--task-id=far"])).rejects.toMatchObject({ code: "NO_WORKTREE" })
  })

  test("a verb the other Rove does not know is reported as too old", async () => {
    const api = createBridgeApi(client, {
      machineOf: () => "mac",
      forward: async () =>
        ({ apiVersion: 1, ok: false, error: { code: "MACHINE_VERSION_SKEW", message: "no" } }) as never,
    })
    await expect(api.verb("archive", ["--task-id=far"])).rejects.toMatchObject({
      code: "MACHINE_VERSION_SKEW",
      detail: { machine: "mac" },
    })
  })
})

describe("daemon requests for a session on another machine", () => {
  const setup = () => {
    const here: string[] = []
    const there: string[] = []
    const client = {
      request: async (name: string, payload: { taskId?: string }) => {
        here.push(`${name}:${payload?.taskId ?? ""}`)
        if (name === "task.get") throw Object.assign(new Error("task not found"), { code: "TASK_NOT_FOUND" })
        return {}
      },
    } as never
    const api = createBridgeApi(client, {
      machineOf: (id) => (id === "far" ? "mac" : undefined),
      forward: async () => ({}) as never,
      request: async (alias, name) => {
        there.push(`${alias}:${name}`)
        return {}
      },
      localTasks: () => [{ id: "near" }] as never,
    })
    return { api, here, there }
  }

  test("go to the machine the session is on, once", async () => {
    const { api, here, there } = setup()
    await api.rpc("pr.merge", { taskId: "far" })
    await api.rpc("pr.merge", { taskId: "near" })
    expect(there).toEqual(["mac:pr.merge"])
    expect(here).toEqual(["pr.merge:near"])
  })

  test("a session nobody knows is an error, never run here", async () => {
    const { api, here } = setup()
    await expect(api.rpc("pr.merge", { taskId: "lost" })).rejects.toMatchObject({ code: "TASK_NOT_FOUND" })
    await expect(api.rpc("pr.merge", {})).rejects.toMatchObject({ code: "BAD_ARGS" })
    expect(here).toEqual(["task.get:lost"])
  })
})
