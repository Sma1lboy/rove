import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import type { TabRow, TaskRow, TasksPayload } from "rove-bridge/protocol"
import { BridgeClient } from "../src/bridge.ts"
import { ensureLocale, locale, t } from "../src/i18n/index.ts"
import { AppModel } from "../src/model.ts"
import { forgetToken, rememberOpenAuth, rememberedOpenAuth, saveToken } from "../src/relay/auth.ts"
import { BOOT_CACHE_KEY, clearBootSnapshot, loadBootSnapshot, saveBootSnapshot } from "../src/shell/boot/boot-cache.ts"
import { tc } from "../src/shell/tui-copy.ts"
import { fakeIndexedDB } from "./fixtures/fake-idb.ts"

const saved = {
  window: globalThis.window,
  document: globalThis.document,
  localStorage: globalThis.localStorage,
  sessionStorage: globalThis.sessionStorage,
  ws: globalThis.WebSocket,
}

function makeStorage() {
  const data = new Map<string, string>()
  return {
    data,
    get length() {
      return data.size
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  }
}

function task(id: string): TaskRow {
  return {
    id,
    title: id,
    label: id,
    branch: "main",
    repo: "/r",
    kind: "managed",
    status: "backlog",
    group: "idle",
    rank: 0,
    activity: null,
    engine: null,
    pr: null,
    report: null,
    deleting: false,
  }
}

function tab(id: string): TabRow {
  return { id, kind: "engine", title: id, alive: true } as TabRow
}

let ls: ReturnType<typeof makeStorage>
let ss: ReturnType<typeof makeStorage>

beforeEach(() => {
  ls = makeStorage()
  ss = makeStorage()
  Object.assign(globalThis, {
    localStorage: ls,
    sessionStorage: ss,
    window: { location: { host: "127.0.0.1:7878", hash: "", pathname: "/", search: "" } },
  })
})

afterEach(() => {
  Object.assign(globalThis, {
    window: saved.window,
    document: saved.document,
    localStorage: saved.localStorage,
    sessionStorage: saved.sessionStorage,
    WebSocket: saved.ws,
  })
})

function tasksPayload(tasks: TaskRow[], archived?: TaskRow[]): TasksPayload {
  return { tasks, ...(archived ? { archived } : {}), attention: [], gates: [], rev: 1 }
}

describe("SWR localStorage boot snapshot", () => {
  test("hydrates tasks, remote, and bounded tabs for the same host and ignores other hosts", () => {
    const payload = tasksPayload([task("t1"), task("t2")])
    expect(
      saveBootSnapshot(
        { tasks: payload, remote: [task("r1")], tabs: { t1: [tab("tab-1")], t2: [tab("tab-2")] } },
        "t1",
        ["t2"],
      ),
    ).toBe(true)

    const warm = loadBootSnapshot()
    expect(warm.tasks?.tasks.map((row) => row.id)).toEqual(["t1", "t2"])
    expect(warm.remote.map((row) => row.id)).toEqual(["r1"])
    expect(warm.tabs.t1?.map((row) => row.id)).toEqual(["tab-1"])
    expect(warm.tabs.t2?.map((row) => row.id)).toEqual(["tab-2"])

    Object.assign(globalThis, { window: { location: { host: "other:9999" } } })
    expect(loadBootSnapshot().tasks).toBeNull()
  })

  test("opening a cached tab cannot start an old bot update countdown again", () => {
    const pending = { ...tab("tab-1"), updating: { remainingMs: 30_000 } }
    const boot = { tasks: tasksPayload([task("t1")]), remote: [], tabs: { t1: [pending] } }
    expect(saveBootSnapshot(boot, "t1")).toBe(true)
    expect(loadBootSnapshot().tabs.t1).toEqual([tab("tab-1")])
  })

  test("a bot preview cached before Markdown was stripped shows as words; a current one is left alone", () => {
    const said = (id: string, text: string): TaskRow => ({ ...task(id), botSaid: { text } })
    const old = tasksPayload([said("b1", "改完了。 - **PR:** [#101](h…")])
    ls.setItem(
      BOOT_CACHE_KEY,
      JSON.stringify({ v: 1, host: "127.0.0.1:7878", at: Date.now(), tasks: old, remote: [], tabs: {} }),
    )
    expect(loadBootSnapshot().tasks?.tasks[0]?.botSaid?.text).toBe("改完了。 PR: #101…")
    const current = tasksPayload([said("b1", "- `**b**` [x](y)")])
    expect(saveBootSnapshot({ tasks: current, remote: [], tabs: {} }, null)).toBe(true)
    expect(loadBootSnapshot().tasks?.tasks[0]?.botSaid?.text).toBe("- `**b**` [x](y)")
  })

  test("strips archived rows when snapshot nears the byte cap", () => {
    const big = "x".repeat(120_000)
    const archived = [
      { ...task("a1"), title: big },
      { ...task("a2"), title: big },
    ]
    const payload = tasksPayload([task("t1")], archived)
    expect(saveBootSnapshot({ tasks: payload, remote: [], tabs: { t1: [tab("tab-1")] } }, "t1")).toBe(true)
    const warm = loadBootSnapshot()
    expect(warm.tasks?.tasks.map((row) => row.id)).toEqual(["t1"])
    expect(warm.tasks?.archived).toBeUndefined()
  })

  test("forgetToken clears cached attachment photos and pending metadata", async () => {
    const idb = fakeIndexedDB()
    Object.assign(globalThis, { indexedDB: idb.factory })
    ss.setItem("rove.web.attach.T1/tab-1.pending", "[]")
    ss.setItem("rove.web.attach.T1/tab-1", "[]")
    ss.setItem("rove.web.kept", "1")
    try {
      await forgetToken()
      for (let i = 0; i < 5; i++) await Promise.resolve()
      expect(idb.cleared()).toBe(1)
      expect(ss.getItem("rove.web.attach.T1/tab-1.pending")).toBeNull()
      expect(ss.getItem("rove.web.attach.T1/tab-1")).toBeNull()
      expect(ss.getItem("rove.web.kept")).toBe("1")
    } finally {
      Reflect.deleteProperty(globalThis, "indexedDB")
    }
  })

  test("forgetToken clears token, open-auth hint, and boot cache", () => {
    saveToken("a".repeat(43))
    rememberOpenAuth(true)
    expect(rememberedOpenAuth()).toBe(true)
    saveBootSnapshot({ tasks: tasksPayload([task("t1")]), remote: [], tabs: {} }, "t1")
    expect(ls.data.has(BOOT_CACHE_KEY)).toBe(true)

    forgetToken()
    expect(rememberedOpenAuth()).toBe(false)
    expect(ls.data.has(BOOT_CACHE_KEY)).toBe(false)
    expect(loadBootSnapshot().tasks).toBeNull()
  })

  test("handles throwing or missing storage without crashing", () => {
    Object.assign(globalThis, {
      localStorage: {
        getItem() {
          throw new Error("SecurityError")
        },
        setItem() {
          throw new Error("QuotaExceededError")
        },
        removeItem() {
          throw new Error("SecurityError")
        },
      },
    })
    expect(loadBootSnapshot().tasks).toBeNull()
    expect(saveBootSnapshot({ tasks: tasksPayload([task("t1")]), remote: [], tabs: {} }, "t1")).toBe(false)
    expect(() => clearBootSnapshot()).not.toThrow()
    expect(() => rememberOpenAuth(true)).not.toThrow()
    expect(rememberedOpenAuth()).toBe(false)
  })

  test("guest AppModel does not hydrate owner boot cache", () => {
    saveBootSnapshot({ tasks: tasksPayload([task("secret")]), remote: [], tabs: {} }, "secret")
    const client = new BridgeClient("ws://127.0.0.1:7878/ws", "guest-abc")
    const guest = new AppModel(client, { cacheBoot: false })
    expect(guest.tasks.get()).toBeNull()
    const owner = new AppModel(client)
    expect(owner.tasks.get()?.tasks.map((row) => row.id)).toEqual(["secret"])
  })
})

describe("i18n locale loading", () => {
  test("ensureLocale resolves and serves both en and zh web and core copy", async () => {
    const prev = locale.get()
    try {
      await ensureLocale("en")
      locale.set("en")
      const enTitle = t("status.connecting")
      const enCore = tc("update", "refresh.confirmLabel")
      expect(enTitle).not.toBe("status.connecting")
      expect(enCore).not.toBe("refresh.confirmLabel")
      await ensureLocale("zh")
      locale.set("zh")
      expect(t("status.connecting")).not.toBe(enTitle)
      expect(tc("update", "refresh.confirmLabel")).not.toBe(enCore)
    } finally {
      locale.set(prev)
    }
  })
})

describe("BridgeClient boot RPC deduplication", () => {
  class FakeSocket {
    static readonly OPEN = 1
    static all: FakeSocket[] = []
    readyState = 0
    sent: { id: number; op: string; args?: unknown }[] = []
    onopen: (() => void) | null = null
    onclose: ((ev: { code: number }) => void) | null = null
    onmessage: ((ev: { data: string }) => void) | null = null
    constructor() {
      FakeSocket.all.push(this)
    }
    send(raw: string) {
      this.sent.push(JSON.parse(raw))
    }
    close() {}
    open() {
      this.readyState = 1
      this.onopen?.()
    }
    answer(op: string, result: unknown) {
      const req = this.sent.filter((s) => s.op === op).at(-1)
      if (req) this.onmessage?.({ data: JSON.stringify({ id: req.id, ok: true, result }) })
    }
  }

  test("coalesces duplicate concurrent boot RPCs into one wire frame", async () => {
    FakeSocket.all = []
    Object.assign(globalThis, {
      WebSocket: FakeSocket,
      document: { visibilityState: "visible", addEventListener: () => {} },
      window: {
        location: { host: "127.0.0.1:7878" },
        addEventListener: () => {},
        setTimeout: () => 1,
        clearTimeout: () => {},
      },
    })
    const client = new BridgeClient("ws://127.0.0.1:7878/ws", "t")
    client.start()
    const a = client.request<{ starts: unknown[] }>("pendingStart.list")
    const b = client.request<{ starts: unknown[] }>("pendingStart.list")
    const p1 = client.request<{ packs: unknown[] }>("theme.packages")
    const p2 = client.request<{ packs: unknown[] }>("theme.packages")

    const ws = FakeSocket.all[0]
    ws.open()
    ws.answer("hello", { protocol: 1 })
    await Promise.resolve()

    expect(ws.sent.filter((s) => s.op === "pendingStart.list")).toHaveLength(1)
    expect(ws.sent.filter((s) => s.op === "theme.packages")).toHaveLength(1)

    ws.answer("pendingStart.list", { starts: ["s1"] })
    ws.answer("theme.packages", { packs: ["p1"] })
    expect(await a).toEqual({ starts: ["s1"] })
    expect(await b).toEqual({ starts: ["s1"] })
    expect(await p1).toEqual({ packs: ["p1"] })
    expect(await p2).toEqual({ packs: ["p1"] })
  })
})
