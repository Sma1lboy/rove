import { afterEach, describe, expect, test } from "bun:test"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { TERMINAL_OPS } from "../src/ops/session/terminal.ts"
import type { BridgeApi } from "../src/ops/types.ts"
import { ownHome } from "./own-home.ts"
import { AUTH, connect, start, stopServers } from "./server-harness.ts"

const CODEX_INPUT = "\x1b[?2004h› \r\n"

ownHome()
afterEach(stopServers)

function counting() {
  const runs: unknown[] = []
  const h = start({
    areaOps: {
      "tab.send": {
        kind: "write",
        destructive: false,
        wraps: "test",
        async run(a) {
          runs.push(a.prompt)
          return { delivered: true }
        },
      },
    },
  })
  const post = (body: unknown, headers: Record<string, string> = AUTH) =>
    fetch(`${h.url.replace("ws://", "http://")}send`, { method: "POST", headers, body: JSON.stringify(body) })
  return { h, runs, post }
}

describe("a message posted by a page going to the background", () => {
  test("is sent once even when the socket replays it with the same key", async () => {
    const { h, runs, post } = counting()
    const res = await post({ taskId: "T1", prompt: "hi", once: "k1" })
    expect(await res.json()).toEqual({ ok: true, result: { delivered: true } })
    const client = await connect(h.url, AUTH)
    expect((await client.call("tab.send", { taskId: "T1", prompt: "hi", once: "k1" })).result).toEqual({
      delivered: true,
    })
    await client.call("tab.send", { taskId: "T1", prompt: "hi", once: "k2" })
    expect(runs).toEqual(["hi", "hi"])
  })

  test("a group message sent again with the same key after a reconnect posts once", async () => {
    const posts: unknown[] = []
    const h = start({
      areaOps: {
        "bots.groupSend": {
          kind: "write",
          destructive: false,
          wraps: "test",
          async run(a) {
            posts.push(a.text)
            return { seq: posts.length }
          },
        },
      },
    })
    const first = await connect(h.url, AUTH)
    expect((await first.call("bots.groupSend", { id: "G1", text: "hi", once: "g1" })).result).toEqual({ seq: 1 })
    const again = await connect(h.url, AUTH)
    expect((await again.call("bots.groupSend", { id: "G1", text: "hi", once: "g1" })).result).toEqual({ seq: 1 })
    await again.call("bots.groupSend", { id: "G1", text: "hi" })
    expect(posts).toEqual(["hi", "hi"])
  })

  test("needs the bridge token", async () => {
    const { runs, post } = counting()
    expect((await post({ taskId: "T1", prompt: "hi", once: "k3" }, {})).status).toBe(401)
    expect(runs).toEqual([])
  })
})

test("the attached composer writes a multiline prompt and attachment once, even across HTTP recovery", async () => {
  const h = start({ areaOps: TERMINAL_OPS })
  h.pty.peeked = CODEX_INPUT
  const client = await connect(h.url, AUTH)
  const target = { taskId: "T1", tabId: "tab-1" }
  const prompt = "第一行\n第二行\n\nimages[0]: /tmp/shot.png"
  const message = { ...target, prompt, terminalEngine: "codex", once: "attached-multiline" }
  expect((await client.call("term.attach", target)).ok).toBe(true)
  h.pty.calls.length = 0
  expect((await client.call("tab.send", message)).result).toEqual({ delivered: true })
  const res = await fetch(`${h.url.replace("ws://", "http://")}send`, {
    method: "POST",
    headers: AUTH,
    body: JSON.stringify(message),
  })
  expect(await res.json()).toMatchObject({ ok: true, result: { delivered: true } })
  expect(h.pty.calls.filter(([op]) => op === "pty.write")).toEqual([
    ["pty.write", { key: "T1::tab-1", data: `\x1b[200~${prompt} \x1b[201~` }],
    ["pty.write", { key: "T1::tab-1", data: "\x1b[F\r" }],
  ])
})

test("only the socket attached to the exact tab can take the direct path, and queue still uses send", async () => {
  const verbs: string[] = []
  const h = start({
    areaOps: TERMINAL_OPS,
    api: {
      async verb<T>(name: string) {
        verbs.push(name)
        return { delivered: true } as T
      },
      async rpc() {
        throw new Error("unexpected RPC")
      },
    },
  })
  const owner = await connect(h.url, AUTH)
  const other = await connect(h.url, AUTH)
  const target = { taskId: "T1", tabId: "tab-1" }
  const args = { ...target, prompt: "hello", terminalEngine: "codex" }
  expect((await owner.call("term.attach", target)).ok).toBe(true)
  await other.call("tab.send", args)
  await owner.call("tab.send", { ...args, tabId: "tab-2" })
  await owner.call("tab.send", { ...args, queue: true })
  await owner.call("tab.send", { ...target, prompt: "chat" })
  expect(verbs).toEqual(["send", "send", "send", "send"])
  expect(h.pty.calls.some(([op]) => op === "pty.write")).toBe(false)
})

test("a lost write acknowledgement never triggers a second paste on replay", async () => {
  const h = start({ areaOps: TERMINAL_OPS })
  h.pty.peeked = CODEX_INPUT
  const client = await connect(h.url, AUTH)
  const target = { taskId: "T1", tabId: "tab-1" }
  expect((await client.call("term.attach", target)).ok).toBe(true)
  const message = { ...target, terminalEngine: "codex", once: "uncertain-submit", prompt: "hi" }
  h.pty.hostDown = true
  const first = await client.call("tab.send", message)
  expect(first.result).toMatchObject({ delivered: false })
  h.pty.hostDown = false
  expect((await client.call("tab.send", message)).result).toEqual(first.result)
  expect(h.pty.calls.filter(([op]) => op === "pty.write")).toHaveLength(1)
})

test("when only Enter failed the page learns the text is already typed, and a replay types nothing more", async () => {
  const h = start({ areaOps: TERMINAL_OPS })
  h.pty.peeked = CODEX_INPUT
  const client = await connect(h.url, AUTH)
  const target = { taskId: "T1", tabId: "tab-1" }
  expect((await client.call("term.attach", target)).ok).toBe(true)
  const message = { ...target, terminalEngine: "codex", once: "typed-only", prompt: "hi" }
  h.pty.enterFails = true
  expect((await client.call("tab.send", message)).error).toMatchObject({ code: "TYPED_NOT_SENT" })
  h.pty.enterFails = false
  expect((await client.call("tab.send", message)).error).toMatchObject({ code: "UNCONFIRMED" })
  expect(h.pty.calls.filter(([op]) => op === "pty.write")).toHaveLength(2)
})

describe("the box under an attached terminal", () => {
  const target = { taskId: "T1", tabId: "tab-1" }
  const message = { ...target, terminalEngine: "codex", prompt: "rm notes" }

  async function attached(api: Partial<BridgeApi>) {
    const verbs: string[] = []
    const h = start({
      areaOps: TERMINAL_OPS,
      api: {
        async verb<T>(name: string): Promise<T> {
          verbs.push(name)
          return { delivered: true } as T
        },
        rpc: async <T>() => ({}) as T,
        ...api,
      },
    })
    h.pty.peeked = "\x1b[?2004h› fix the login page\r\n\r\nuser@mac repo % "
    h.pty.sessions = [{ key: "T1::tab-1", alive: true, pid: process.pid }]
    const client = await connect(h.url, AUTH)
    expect((await client.call("term.attach", target)).ok).toBe(true)
    const writes = () => h.pty.calls.filter(([op]) => op === "pty.write").length
    return { client, verbs, writes }
  }

  test("types nothing when Codex already exited, though its old message is still on screen", async () => {
    const { client, writes } = await attached({ localTask: (id) => ({ id, vendor: "codex" }) as SerializedTask })
    expect((await client.call("tab.send", message)).result).toMatchObject({ delivered: false })
    expect(writes()).toBe(0)
  })

  test("knows an engine by the session's own launch command", async () => {
    const own = Bun.spawn(["sleep", "30"])
    try {
      const task = { id: "T1", vendor: "codex", command: "sleep 30" } as SerializedTask
      const { client, writes } = await attached({ localTask: () => task })
      expect((await client.call("tab.send", message)).result).toEqual({ delivered: true })
      expect(writes()).toBe(2)
    } finally {
      own.kill()
    }
  })

  test("leaves a session on another computer to that computer, which can see its engine", async () => {
    const { client, verbs, writes } = await attached({ localTask: () => undefined })
    expect((await client.call("tab.send", message)).result).toEqual({ delivered: true })
    expect([verbs, writes()]).toEqual([["send"], 0])
  })
})
