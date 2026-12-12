import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { getBot } from "@sma1lboy/rove-core/bots/store.ts"
import { chatDeps, chatOps } from "../src/ops/chat.ts"
import { AUTH, connect, start, stopServers } from "./server-harness.ts"
import { fakeApi } from "./task-ops-harness.ts"

const before = process.env.ROVE_HOME_DIR
let home = ""

afterEach(() => {
  if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = before
  rmSync(home, { recursive: true, force: true })
})

test("closing the creating socket before the bot session opens still sends one greeting", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-chat-ops-"))
  process.env.ROVE_HOME_DIR = home
  const found = chatDeps.claude
  const opening = Promise.withResolvers<void>()
  const opened = Promise.withResolvers<{ taskId: string }>()
  const sent = Promise.withResolvers<void>()
  const { api, calls } = fakeApi({
    "task.openDir": () => {
      opening.resolve()
      return opened.promise
    },
    send: () => {
      sent.resolve()
      return { delivered: true }
    },
  })
  try {
    chatDeps.claude = async () => "/bin/claude"
    const server = start({ api, areaOps: chatOps })
    const { ws, call } = await connect(server.url, AUTH)
    const closed = Promise.withResolvers<void>()
    ws.onclose = () => closed.resolve()
    void call("bots.create", { name: "Sky", hello: "hello", confirmHello: true })
    await opening.promise
    ws.close()
    await closed.promise
    opened.resolve({ taskId: "T-SKY" })
    await sent.promise
    expect(calls.filter((c) => "verb" in c && c.verb === "send")).toEqual([
      { verb: "send", argv: ["--task-id=T-SKY", "--plain", "--prompt=hello"] },
    ])
  } finally {
    chatDeps.claude = found
    stopServers()
  }
})

test("bot creation reports only unconfirmed greetings without losing the created session", async () => {
  home = mkdtempSync(join(tmpdir(), "rove-chat-ops-"))
  process.env.ROVE_HOME_DIR = home
  const found = chatDeps.claude
  try {
    chatDeps.claude = async () => "/bin/claude"
    for (const [name, send, ok] of [
      ["Sent", { delivered: true }, true],
      ["Held", { queued: true }, true],
      ["Lost", { delivered: false }, false],
      [
        "Failed",
        () => {
          throw new Error("offline")
        },
        false,
      ],
    ] as const) {
      const taskId = `T-${name}`
      const { api, calls } = fakeApi({ "task.openDir": { taskId }, send })
      const result = await chatOps["bots.create"]?.run({ name, hello: "hello", confirmHello: true }, { api })
      expect(result).toEqual(ok ? { taskId } : { taskId, unconfirmedGreeting: name })
      expect(calls.filter((c) => "verb" in c && c.verb === "send")).toEqual([
        { verb: "send", argv: [`--task-id=${taskId}`, "--plain", "--prompt=hello"] },
      ])
      expect(getBot(name.toLowerCase())?.taskId).toBe(taskId)
    }
  } finally {
    chatDeps.claude = found
  }
})
