import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { headlessControlPath, headlessLivePath } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { type TerminalOpDeps, terminalOps } from "../src/ops/session/terminal.ts"
import { BridgeError } from "../src/transport/protocol.ts"
import { ownHome } from "./own-home.ts"
import { isolateTaskOpDeps } from "./task-ops-harness.ts"

isolateTaskOpDeps()
ownHome()

const TASK = "01M4756MVZKGC84R07M659BEJW"

async function send(args: Record<string, unknown>) {
  const calls: { name: string; argv: readonly string[] }[] = []
  const api = {
    async verb<T>(name: string, argv: readonly string[]): Promise<T> {
      calls.push({ name, argv })
      return { delivered: true } as T
    },
    async rpc<T>(): Promise<T> {
      return {} as T
    },
  }
  const result = await terminalOps({} as TerminalOpDeps)["tab.send"]?.run(
    { taskId: TASK, tabId: "tab-1", ...args },
    { api },
  )
  return { result, calls, api }
}

test("a message sent while the agent waits on a question closes the card and reaches the agent now", async () => {
  const before = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-ask-reply-"))
  try {
    const live = headlessLivePath(TASK, "tab-1")
    mkdirSync(dirname(live), { recursive: true })
    const ask = { id: "q:0", title: "Which?", body: [], options: [{ key: "0", label: "A" }] }
    writeFileSync(live, JSON.stringify({ pid: process.pid, engine: "claude", working: true, defersCards: true, ask }))
    for (const queue of [false, true]) {
      const { result, calls } = await send({ prompt: "neither", queue })
      expect(result).toEqual({ delivered: true })
      expect(calls).toEqual([])
    }
    const lines = readFileSync(headlessControlPath(TASK, "tab-1"), "utf8").trim().split("\n")
    expect(lines.map((line) => JSON.parse(line))).toEqual(Array(2).fill({ op: "reply", text: "neither", own: true }))

    writeFileSync(live, JSON.stringify({ pid: process.pid, engine: "claude", working: true, ask }))
    const old = await send({ prompt: "older host" })
    expect(old.calls.map((c) => c.name)).toEqual(["send"])

    writeFileSync(live, JSON.stringify({ pid: process.pid, engine: "claude", working: true, ask: null }))
    const busy = await send({ prompt: "later", queue: true })
    expect(busy.calls.map((c) => c.name)).toEqual(["send"])
    expect(busy.calls[0]?.argv).toContain("--queue")
  } finally {
    if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
    else process.env.ROVE_HOME_DIR = before
  }
})

test("a message written under another question, or before one came up, is refused and never reaches the engine", async () => {
  const before = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-ask-moved-"))
  try {
    const live = headlessLivePath(TASK, "tab-1")
    mkdirSync(dirname(live), { recursive: true })
    const host = { pid: process.pid, engine: "claude", working: true, followUps: true, defersCards: true }
    const ask = { id: "q:1", title: "Which?", body: [], options: [], question: true }
    writeFileSync(live, JSON.stringify({ ...host, ask }))
    for (const args of [{ ask: "q:0" }, { ask: "" }, { ask: "", followUp: true, once: "x" }])
      await expect(send({ prompt: "blue", ...args })).rejects.toMatchObject({ code: "QUESTION_CHANGED" })
    await expect(send({ prompt: "blue", ask: "q:1" })).resolves.toMatchObject({ result: { delivered: true } })
    const lines = readFileSync(headlessControlPath(TASK, "tab-1"), "utf8").trim().split("\n")
    expect(lines.map((line) => JSON.parse(line))).toEqual([{ op: "reply", text: "blue", own: true, ask: "q:1" }])

    await expect(send({ prompt: "my notes", aside: true })).resolves.toMatchObject({ result: { delivered: true } })
    const last = readFileSync(headlessControlPath(TASK, "tab-1"), "utf8").trim().split("\n").at(-1) ?? ""
    expect(JSON.parse(last)).toEqual({ op: "reply", text: "my notes", own: true, ask: "" })

    writeFileSync(live, JSON.stringify({ ...host, ask: null }))
    await expect(send({ prompt: "blue", ask: "q:1" })).rejects.toMatchObject({ code: "QUESTION_CHANGED" })
  } finally {
    if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
    else process.env.ROVE_HOME_DIR = before
  }
})

test("a bot that confirms each message gets it through the send verb, which names the question", async () => {
  const live = headlessLivePath(TASK, "tab-1")
  mkdirSync(dirname(live), { recursive: true })
  const ask = { id: "q:1", title: "Which?", body: [], options: [], question: true }
  writeFileSync(live, JSON.stringify({ pid: process.pid, engine: "claude", defersCards: true, took: [], ask }))
  const named = async (args: Record<string, unknown>) =>
    (await send({ prompt: "blue", ...args })).calls[0]?.argv.filter((arg) => arg.startsWith("--ask"))
  expect(await named({ ask: "q:1" })).toEqual(["--ask=q:1"])
  expect(await named({ ask: "" })).toEqual(["--ask=none"])
  expect(await named({})).toEqual(["--ask=any"])
  expect(await named({ aside: true })).toEqual([])
})

test("a daemon too old to know the question flag does not stop a message to a bot that confirms", async () => {
  const live = headlessLivePath(TASK, "tab-1")
  mkdirSync(dirname(live), { recursive: true })
  const host = { pid: process.pid, engine: "claude", defersCards: true, ask: null }
  writeFileSync(live, JSON.stringify({ ...host, took: [{ id: "k1" }] }))
  const verb = async () => {
    throw new BridgeError("BAD_FLAG", 'unknown flag --ask for "send"')
  }
  const args = { taskId: TASK, tabId: "tab-1", prompt: "blue", ask: "", once: "k1" }
  const api = { verb, rpc: async () => ({}) } as never
  const op = terminalOps({} as TerminalOpDeps)["tab.send"]
  expect(await op?.run(args, { api })).toEqual({ delivered: true })
  writeFileSync(live, JSON.stringify({ ...host, took: [{ id: "k2", refused: true }] }))
  await expect(op?.run({ ...args, once: "k2" }, { api })).rejects.toMatchObject({ code: "QUESTION_CHANGED" })
})

test("a busy bot holds the follow-up outside the running turn and Send now targets that same message", async () => {
  const before = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-follow-up-"))
  try {
    const live = headlessLivePath(TASK, "tab-1")
    mkdirSync(dirname(live), { recursive: true })
    writeFileSync(live, JSON.stringify({ pid: process.pid, working: true, followUps: true }))
    const { result, calls, api } = await send({ prompt: "redirect", followUp: true, once: "unique" })
    expect(result).toEqual({ delivered: true, followUp: "unique" })
    expect(calls).toEqual([])
    await terminalOps({} as TerminalOpDeps)["tab.interrupt"]?.run(
      { taskId: TASK, tabId: "tab-1", followUp: "unique" },
      { api },
    )
    expect(
      readFileSync(headlessControlPath(TASK, "tab-1"), "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line)),
    ).toEqual([
      { op: "follow-up", id: "unique", text: "redirect" },
      { op: "send-now", id: "unique" },
    ])
  } finally {
    if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
    else process.env.ROVE_HOME_DIR = before
  }
})

test("a message for a session that is being restarted waits until it is back", async () => {
  const asked: string[] = []
  const api = {
    async verb<T>(name: string): Promise<T> {
      asked.push(name)
      return { delivered: true } as T
    },
    async rpc<T>(name: string): Promise<T> {
      if (name !== "tabs.get") return {} as T
      const back = asked.push(name) > 2
      return { state: { tabs: [{ kind: "engine", id: "tab-1", ...(back ? {} : { reopening: Date.now() }) }] } } as T
    },
  }
  await terminalOps({} as TerminalOpDeps)["tab.send"]?.run({ taskId: TASK, tabId: "tab-1", prompt: "hi" }, { api })
  expect(asked).toEqual(["tabs.get", "tabs.get", "tabs.get", "send"])
})
