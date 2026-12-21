import { afterEach, describe, expect, test } from "bun:test"
import { AccessDenied, type AccessVerifier } from "../src/auth/cf-access.ts"
import { TaskFeed } from "../src/feeds/feed.ts"
import { TabFeed } from "../src/feeds/tab-feed.ts"
import { GATE_OPS } from "../src/ops/tasks/gates.ts"
import type { OpTable } from "../src/ops/types.ts"
import type { RoveOps } from "../src/rove-ops.ts"
import { sendFrame } from "../src/transport/peer.ts"
import type { TasksPayload } from "../src/transport/protocol.ts"
import {
  AUTH,
  type FakePty,
  ROWS,
  TOKEN,
  connect,
  fakeOps,
  start,
  stopServers,
  upgradeStatus,
} from "./server-harness.ts"

afterEach(stopServers)
describe("auth", () => {
  test("no token, a wrong token, a same-length wrong token, and a query-string token are all refused", async () => {
    const h = start()
    expect(await upgradeStatus(h.url)).toBe(401)
    expect(await upgradeStatus(h.url, { Authorization: "Bearer nope" })).toBe(401)
    expect(await upgradeStatus(h.url, { Authorization: `Bearer ${"x".repeat(43)}` })).toBe(401)
    expect(await upgradeStatus(`${h.url}?token=${TOKEN}`)).toBe(401)
  })

  test("the right Bearer header opens a socket", async () => {
    const h = start()
    const c = await connect(h.url, AUTH)
    expect((await c.call("hello")).ok).toBe(true)
  })
})

describe("cloudflare access layer", () => {
  const access: AccessVerifier = {
    async verify(assertion) {
      if (assertion !== "good-jwt")
        throw new AccessDenied(assertion ? "bad JWT signature" : "missing Cf-Access-Jwt-Assertion header")
    },
  }

  test("both layers must pass: a valid token without an Access JWT is refused and logged without secrets", async () => {
    const lines: string[] = []
    const h = start({ access, log: (line) => lines.push(line) })
    expect(await upgradeStatus(h.url, AUTH)).toBe(401)
    expect(await upgradeStatus(h.url, { ...AUTH, "Cf-Access-Jwt-Assertion": "forged" })).toBe(401)
    expect(await upgradeStatus(h.url, { "Cf-Access-Jwt-Assertion": "good-jwt" })).toBe(401)
    expect(lines).toHaveLength(3)
    expect(lines[0]).toContain("missing Cf-Access-Jwt-Assertion")
    expect(lines.join("\n")).not.toContain(TOKEN)
    expect(lines.join("\n")).not.toContain("forged")
  })

  test("a valid Access JWT plus the token opens a socket", async () => {
    const h = start({ access })
    const c = await connect(h.url, { ...AUTH, "Cf-Access-Jwt-Assertion": "good-jwt" })
    expect((await c.call("hello")).ok).toBe(true)
  })
})

describe("op allowlist", () => {
  test("an op outside the allowlist is refused by name, not passed to the daemon", async () => {
    const h = start()
    const c = await connect(h.url, AUTH)
    const res = await c.call("task.setActive", { taskId: "T1" })
    expect(res.error?.code).toBe("UNKNOWN_OP")
  })

  test("a malformed frame gets an error reply instead of killing the socket", async () => {
    const h = start()
    const c = await connect(h.url, AUTH)
    const bad = Promise.withResolvers<string>()
    c.ws.addEventListener("message", (e) => bad.resolve(String(e.data)), { once: true })
    c.ws.send("{not json")
    expect(JSON.parse(await bad.promise).error.code).toBe("BAD_FRAME")
    expect((await c.call("hello")).ok).toBe(true)
  })
})

describe("op.progress", () => {
  test("an op's progress lines reach only the socket that asked, tagged with that request's id, before its reply", async () => {
    const areaOps: OpTable = {
      "demo.slow": {
        kind: "read",
        destructive: false,
        wraps: "test",
        run: async (_args, ctx) => {
          ctx.progress?.("one")
          ctx.progress?.("two")
          return {}
        },
      },
    }
    const h = start({ areaOps })
    const asker = await connect(h.url, AUTH)
    const bystander = await connect(h.url, AUTH)
    await asker.call("demo.slow")
    expect(asker.pushes.filter((p) => p.event === "op.progress").map((p) => p.data)).toEqual([
      { id: 1, line: "one" },
      { id: 1, line: "two" },
    ])
    expect(bystander.pushes.filter((p) => p.event === "op.progress")).toEqual([])
  })
})

describe("tab.new", () => {
  test("without a prompt it opens an empty tab (engine by default)", async () => {
    const seen: Array<[string, unknown]> = []
    const newTab: RoveOps["newTab"] = async (taskId, tab) => {
      seen.push([taskId, tab])
      return { tabId: "tab-3" }
    }
    const h = start({ ops: { ...fakeOps(), newTab } })
    const c = await connect(h.url, AUTH)

    expect((await c.call("tab.new", { taskId: "T1", kind: "shell" })).result).toEqual({ tabId: "tab-3" })
    expect((await c.call("tab.new", { taskId: "T1" })).result).toEqual({ tabId: "tab-3" })
    await c.call("tab.new", { taskId: "T1", prompt: "go", engine: "codex" })
    expect(seen).toEqual([
      ["T1", { kind: "shell", prompt: undefined, engine: undefined }],
      ["T1", { kind: "engine", prompt: undefined, engine: undefined }],
      ["T1", { kind: "engine", prompt: "go", engine: "codex" }],
    ])
  })

  test.each([
    { taskId: "T1", kind: "shell", prompt: "go" },
    { taskId: "T1", kind: "shell", engine: "codex" },
    { taskId: "T1", kind: "terminal" },
  ])("a shell with a prompt or engine, or an unknown kind, is BAD_ARGS: %p", async (args) => {
    const seen: unknown[] = []
    const newTab: RoveOps["newTab"] = async (taskId, tab) => {
      seen.push([taskId, tab])
      return { tabId: "tab-3" }
    }
    const c = await connect(start({ ops: { ...fakeOps(), newTab } }).url, AUTH)
    expect((await c.call("tab.new", args)).error?.code).toBe("BAD_ARGS")
    expect(seen).toEqual([])
  })
})

describe("task feed", () => {
  test("a subscriber gets the snapshot, then a push when a row changes or a new episode starts, not when only its age ticks", async () => {
    const h = start()
    const c = await connect(h.url, AUTH)
    const first = await c.call("tasks.subscribe")
    expect(first.result).toEqual({ ...ROWS, rev: 1, archivedKey: "" })
    const row = {
      id: "T1",
      title: "t",
      label: "t",
      branch: "b",
      repo: "/r",
      kind: "task",
      status: "backlog",
      group: "working" as const,
      rank: 3,
      activity: { state: "running", forMs: 1, since: 5000 },
      engine: null,
      pr: null,
      report: null,
      deleting: false,
    }
    h.setRows({ tasks: [row], attention: [], gates: [] })
    await h.feed.refresh()
    h.setRows({
      tasks: [{ ...row, activity: { state: "running", forMs: 9000, since: 5000 } }],
      attention: [],
      gates: [],
    })
    await h.feed.refresh()
    h.setRows({ tasks: [{ ...row, activity: { state: "running", forMs: 2, since: 60000 } }], attention: [], gates: [] })
    await h.feed.refresh()
    await c.call("hello")
    expect(c.pushes.filter((p) => p.event === "tasks")).toHaveLength(2)
  })

  test("a later subscriber gets the cached list without a read, its timers aged to now", async () => {
    let clock = 1_000_000
    let reads = 0
    const row = {
      id: "T1",
      title: "t",
      label: "t",
      branch: "b",
      repo: "/r",
      kind: "task",
      status: "backlog",
      group: "working" as const,
      rank: 3,
      activity: { state: "running", forMs: 4000 },
      engine: null,
      pr: null,
      report: null,
      deleting: false,
    }
    const feed = new TaskFeed(
      async () => {
        reads++
        return { tasks: [row], attention: [], gates: [] }
      },
      () => clock,
    )
    await feed.current()
    clock += 7000
    const later = await feed.current()
    expect(reads).toBe(1)
    expect(later.tasks[0]?.activity?.forMs).toBe(11_000)
  })

  test("a client that asks for archived rows later gets them apart, named by a key that moves only when they do", async () => {
    const row = (id: string, title: string) =>
      ({ id, title, activity: null }) as unknown as TasksPayload["tasks"][number]
    const h = start()
    h.setRows({ tasks: [row("L", "live")], attention: [], gates: [], archived: [row("A", "old")] })
    await h.feed.refresh()
    const c = await connect(h.url, AUTH)
    const first = (await c.call("tasks.subscribe", { patches: true, archived: "later" })).result as TasksPayload
    expect(first.archived).toBeUndefined()
    expect(first.archivedKey).toBeTruthy()
    const later = (await c.call("tasks.archived")).result as TasksPayload
    expect(later.archivedKey).toBe(first.archivedKey)
    expect(later.archived?.map((r) => r.id)).toEqual(["A"])

    h.setRows({ tasks: [row("L", "renamed")], attention: [], gates: [], archived: [row("A", "old")] })
    await h.feed.refresh()
    h.setRows({ tasks: [row("L", "renamed")], attention: [], gates: [], archived: [row("A", "new")] })
    await h.feed.refresh()
    await c.call("hello")
    const keys = c.pushes
      .filter((p) => p.event === "tasks.patch")
      .map((p) => (p.data as { archivedKey?: string }).archivedKey)
    expect(keys[0]).toBeUndefined()
    expect(keys[1]).toBeTruthy()
    expect(keys[1]).not.toBe(first.archivedKey)
    const old = (await (await connect(h.url, AUTH)).call("tasks.subscribe")).result as TasksPayload
    expect(old.archived?.map((r) => r.title)).toEqual(["new"])
    expect(old.archivedKey).toBe(keys[1])
  })

  test("a task subscriber gets a tabs push naming the tasks whose tabs changed", async () => {
    let state: Record<string, unknown> = { "terminalTabs.T1": { tabs: [{ id: "tab-1", title: "old" }] } }
    const tabs = new TabFeed(() => state)
    const h = start({ tabs })
    const c = await connect(h.url, AUTH)
    await c.call("tasks.subscribe")
    state = { "terminalTabs.T1": { tabs: [{ id: "tab-1", title: "new" }, { id: "tab-2" }] } }
    tabs.check()
    await c.call("hello")
    expect(c.pushes.filter((p) => p.event === "tabs")).toEqual([{ event: "tabs", data: { taskIds: ["T1"] } }])
  })
})

describe("terminal forwarding", () => {
  test("attach replays the shared session, forwards only attached streams, and input reaches the PTY", async () => {
    const h = start()
    const c = await connect(h.url, AUTH)

    const early = await c.call("term.input", { stream: "T1::tab-1", data: "x" })
    expect(early.error?.code).toBe("NOT_ATTACHED")

    const attached = await c.call("term.attach", { taskId: "T1", tabId: "tab-1" })
    expect(attached.result).toEqual({
      stream: "T1::tab-1",
      alive: true,
      replay: Buffer.from("hello").toString("base64"),
      cols: 80,
      rows: 24,
    })
    const open = h.pty.calls.find(([n]) => n === "pty.open")?.[1] as Record<string, unknown>
    expect(open.cols).toBeUndefined()
    h.pty.emit("pty.size", { key: "T1::tab-1", cols: 200, rows: 50 })
    h.pty.emit("pty.size", { key: "OTHER::tab-1", cols: 10, rows: 5 })

    h.pty.emit("pty.data", { key: "T1::tab-1", data: "AAA=" })
    h.pty.emit("pty.data", { key: "OTHER::tab-1", data: "BBB=" })
    await c.call("term.input", { stream: "T1::tab-1", data: "yes\r" })
    expect(h.pty.calls).toContainEqual(["pty.write", { key: "T1::tab-1", data: "yes\r" }])
    expect(c.pushes.filter((p) => p.event === "term.data")).toEqual([
      { event: "term.data", data: { stream: "T1::tab-1", data: "AAA=" } },
    ])
    expect(c.pushes.filter((p) => p.event === "term.size")).toEqual([
      { event: "term.size", data: { stream: "T1::tab-1", cols: 200, rows: 50 } },
    ])

    await c.call("term.detach", { stream: "T1::tab-1" })
    h.pty.emit("pty.data", { key: "T1::tab-1", data: "CCC=" })
    await c.call("hello")
    expect(c.pushes.filter((p) => p.event === "term.data")).toHaveLength(1)
  })

  test("a viewport tab attaches the session it shows, under that session's own stream and cwd", async () => {
    const ops = {
      ...fakeOps(),
      viewedSession: (taskId: string, tabId: string) =>
        taskId === "MAIN" && tabId === "tab-2" ? { taskId: "T1", tabId: "tab-1", cwd: "/wt/shown" } : null,
    }
    const h = start({ ops })
    const c = await connect(h.url, AUTH)
    const attached = await c.call("term.attach", { taskId: "MAIN", tabId: "tab-2" })
    expect(attached.result).toMatchObject({ stream: "T1::tab-1", alive: true })
    expect(h.pty.calls.find(([n]) => n === "pty.open")?.[1]).toMatchObject({ key: "T1::tab-1", cwd: "/wt/shown" })
  })

  test("revive reopens the tab's own session, or the one a viewport tab shows, and never spawns through the PTY connection", async () => {
    const revived: Array<[string, string]> = []
    const ops = {
      ...fakeOps(),
      viewedSession: (taskId: string, tabId: string) =>
        taskId === "MAIN" && tabId === "tab-2" ? { taskId: "T1", tabId: "tab-1", cwd: "/wt/shown" } : null,
      reviveTab: async (taskId: string, tabId: string) => {
        revived.push([taskId, tabId])
        return { revived: true, resumed: true }
      },
    }
    const h = start({ ops })
    const c = await connect(h.url, AUTH)

    expect((await c.call("term.revive", { taskId: "T1", tabId: "tab-3" })).result).toEqual({
      revived: true,
      resumed: true,
    })
    await c.call("term.revive", { taskId: "MAIN", tabId: "tab-2" })

    expect(revived).toEqual([
      ["T1", "tab-3"],
      ["T1", "tab-1"],
    ])
    expect(h.pty.calls.some(([n]) => n === "pty.open")).toBe(false)
  })

  test("revive with restartExited asks for a relaunch of a session whose engine is gone", async () => {
    const asked: Array<boolean | undefined> = []
    const ops = {
      ...fakeOps(),
      reviveTab: async (_taskId: string, _tabId: string, restartExited?: boolean) => {
        asked.push(restartExited)
        return { revived: true, resumed: false }
      },
    }
    const c = await connect(start({ ops }).url, AUTH)

    await c.call("term.revive", { taskId: "T1", tabId: "tab-1", restartExited: true })
    await c.call("term.revive", { taskId: "T1", tabId: "tab-1" })

    expect(asked).toEqual([true, false])
  })

  test("attach reopens a gone or frozen tab before attaching it live, as a TUI attach does", async () => {
    const revived: string[] = []
    const host: { pty?: FakePty } = {}
    const ops = {
      ...fakeOps(),
      reviveTab: async (taskId: string, tabId: string) => {
        const key = `${taskId}::${tabId}`
        revived.push(key)
        const pty = host.pty as FakePty
        pty.sessions = [...pty.sessions.filter((s) => s.key !== key), { key, alive: true }]
        return { revived: true, resumed: true }
      },
    }
    const h = start({ ops })
    host.pty = h.pty
    const c = await connect(h.url, AUTH)
    expect((await c.call("term.attach", { taskId: "T1", tabId: "tab-9" })).result).toMatchObject({
      stream: "T1::tab-9",
      alive: true,
    })
    expect((await c.call("term.attach", { taskId: "T1", tabId: "tab-2" })).result).toMatchObject({ alive: true })
    await c.call("term.attach", { taskId: "T1", tabId: "tab-1" })
    expect((await c.call("term.attach", { taskId: "T1", tabId: "tab-7", leafId: "leaf-2" })).error?.code).toBe(
      "TAB_NOT_LIVE",
    )
    expect(revived).toEqual(["T1::tab-9", "T1::tab-2"])
  })

  test("when the reopen fails, attach falls back: an unknown tab is refused and a restored corpse is only peeked", async () => {
    const h = start()
    const c = await connect(h.url, AUTH)
    expect((await c.call("term.attach", { taskId: "T1", tabId: "tab-9" })).error?.code).toBe("TAB_NOT_LIVE")
    const frozen = await c.call("term.attach", { taskId: "T1", tabId: "tab-2" })
    expect(frozen.result).toMatchObject({
      alive: false,
      restored: true,
      replay: Buffer.from("frozen").toString("base64"),
    })
    expect(h.pty.calls.some(([n]) => n === "pty.open")).toBe(false)
  })

  test("with no PTY host process every tab is not live, so a client can offer to reopen it", async () => {
    const h = start()
    h.pty.hostDown = true
    const c = await connect(h.url, AUTH)
    expect((await c.call("term.attach", { taskId: "T1", tabId: "tab-1" })).error?.code).toBe("TAB_NOT_LIVE")
  })

  test("fit-to-phone attach carries the phone's size; closing the socket releases the PTY connection", async () => {
    const h = start()
    const c = await connect(h.url, AUTH)
    await c.call("term.attach", { taskId: "T1", tabId: "tab-1", cols: 48, rows: 30 })
    const open = h.pty.calls.find(([n]) => n === "pty.open")?.[1]
    expect(open).toMatchObject({ key: "T1::tab-1", cols: 48, rows: 30 })
    c.ws.close()
    await h.pty.closed.promise
  })
})

describe("attention.dismiss", () => {
  test("a report_missing dismissal carries its deliveryId through to the daemon op", async () => {
    const seen: unknown[][] = []
    const ops = { ...fakeOps(), dismissAttention: async (...a: unknown[]) => void seen.push(a) } as RoveOps
    const h = start({ ops })
    const c = await connect(h.url, AUTH)
    expect((await c.call("attention.dismiss", { taskId: "T1", deliveryId: "d-12" })).ok).toBe(true)
    expect(seen).toEqual([["T1", undefined, "d-12"]])
  })

  describe("gate rows", () => {
    const decision = { taskId: "T1", tabId: "tab-1", state: "decision_needed", unread: true, at: 1, gateId: "g-4" }
    const other = { taskId: "T1", tabId: "tab-1", state: "turn_complete", unread: true, at: 2 }

    async function dismissWith(attention: TasksPayload["attention"], args: Record<string, unknown>) {
      const seen: unknown[][] = []
      const ops = { ...fakeOps(), dismissAttention: async (...a: unknown[]) => void seen.push(a) } as RoveOps
      const h = start({ ops })
      h.setRows({ tasks: [], attention, gates: [] })
      const c = await connect(h.url, AUTH)
      return { reply: await c.call("attention.dismiss", args), seen }
    }

    test("a dismissal that names the gate is refused and touches nothing", async () => {
      const { reply, seen } = await dismissWith([decision], { taskId: "T1", tabId: "tab-1", gateId: "g-4" })
      expect(reply.error?.code).toBe("GATE_NOT_DISMISSABLE")
      expect(seen).toEqual([])
    })

    test("a client that predates gateId cannot dismiss a tab that holds only a decision", async () => {
      const { reply, seen } = await dismissWith([decision], { taskId: "T1", tabId: "tab-1" })
      expect(reply.error?.code).toBe("GATE_NOT_DISMISSABLE")
      expect(seen).toEqual([])
    })

    test("a tab that also holds an ordinary episode still dismisses that episode", async () => {
      const { reply, seen } = await dismissWith([decision, other], { taskId: "T1", tabId: "tab-1" })
      expect(reply.ok).toBe(true)
      expect(seen).toEqual([["T1", "tab-1", undefined]])
    })
  })
})

describe("gate.answer", () => {
  test("is served over the socket and reaches the daemon as the bridge", async () => {
    const calls: unknown[] = []
    const h = start({
      areaOps: GATE_OPS,
      api: {
        verb: async () => {
          throw new Error("no verbs")
        },
        rpc: async (name, payload) => {
          calls.push([name, payload])
          return { delivered: true } as never
        },
      },
    })
    const c = await connect(h.url, AUTH)
    const reply = await c.call("gate.answer", { gateId: "g-2", option: "a", text: "go" })
    expect(reply).toMatchObject({ ok: true, result: { delivered: true } })
    expect(calls).toEqual([["gate.answer", { gateId: "g-2", option: "a", text: "go", by: "bridge" }]])
  })

  test("the default allowlist knows it", async () => {
    const h = start({ areaOps: undefined })
    const c = await connect(h.url, AUTH)
    expect((await c.call("gate.answer", { gateId: "nope" })).error?.code).toBe("BAD_ARGS")
  })
})

describe("engines.list", () => {
  test("a fresh connection re-probes engines once, then coalesces follow-up reads on that socket", async () => {
    const calls: unknown[] = []
    const engines: RoveOps["engines"] = async (opts) => {
      calls.push(opts)
      return []
    }
    const h = start({ ops: { ...fakeOps(), engines } })
    const first = await connect(h.url, AUTH)
    await first.call("engines.list")
    await first.call("engines.list")
    const reloaded = await connect(h.url, AUTH)
    await reloaded.call("engines.list")
    expect(calls).toEqual([{ fresh: true }, { maxAgeMs: 2_000 }, { fresh: true }])
  })

  test("a client that names the list it holds is told it is unchanged, and gets the new one once it moves", async () => {
    let name = "Claude"
    const engines = (async () => [{ id: "claude", name, enabled: true }]) as unknown as RoveOps["engines"]
    const c = await connect(start({ ops: { ...fakeOps(), engines } }).url, AUTH)
    const { replyKey } = (await c.call("engines.list")).result as { replyKey: string }
    expect((await c.call("engines.list", { known: replyKey })).result).toEqual({ unchanged: true })
    name = "Claude Code"
    const moved = (await c.call("engines.list", { known: replyKey })).result as { engines: { name: string }[] }
    expect(moved.engines[0]?.name).toBe("Claude Code")
  })
})

describe("compression", () => {
  test("a tunneled socket negotiates permessage-deflate and a large snapshot arrives intact; the relay ingress does not", async () => {
    const h = start()
    const tasks = Array.from({ length: 400 }, (_, i) => ({ ...ROWS, id: `T${i}`, title: `session ${i}` }))
    h.setRows({ tasks, attention: [], gates: [] } as unknown as TasksPayload)
    const c = await connect(h.url, { ...AUTH, "X-Forwarded-For": "203.0.113.7" })
    expect(c.ws.extensions).toContain("permessage-deflate")
    expect(((await c.call("tasks.subscribe")).result as TasksPayload).tasks).toHaveLength(400)

    const ingress = start({ tokenInQuery: true })
    const relayed = await connect(`${ingress.url}ws?token=${TOKEN}`)
    expect(relayed.ws.extensions).toBe("")
  })

  test("a remote socket gets every frame compressed, short ones too: Safari closes one that mixes them", () => {
    const sent: Array<[string, boolean | undefined]> = []
    const socket = (local: boolean) => ({
      data: { peer: { surface: "web" as const, local } },
      send: (frame: string, compress?: boolean) => sent.push([frame, compress]),
    })
    sendFrame(socket(false), "{}")
    sendFrame(socket(true), "{}")
    expect(sent).toEqual([
      ["{}", true],
      ["{}", false],
    ])
  })
})
