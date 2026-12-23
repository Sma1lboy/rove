import { expect, test } from "bun:test"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { headlessControlPath, headlessLivePath } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { claimSend, noteSend } from "@sma1lboy/rove-daemon/daemon/infra/sent-once.ts"
import { createBridgeApi } from "../src/ops/api.ts"
import { type TerminalOpDeps, terminalOps } from "../src/ops/session/terminal.ts"
import type { runTabSend } from "../src/transport/send-post.ts"
import { ownHome } from "./own-home.ts"
import { isolateTaskOpDeps } from "./task-ops-harness.ts"

isolateTaskOpDeps()

const TASK = "01M4756MVZKGC84R07M659BEJW"
let boots = 0

ownHome()

async function bridge() {
  const fresh = (await import(`../src/transport/send-post.ts?boot=${++boots}`)) as { runTabSend: typeof runTabSend }
  const verbs: (readonly string[])[] = []
  const pasted: string[] = []
  const api = {
    async verb<T>(_name: string, argv: readonly string[]): Promise<T> {
      verbs.push(argv)
      return { delivered: true } as T
    },
    async rpc<T>(): Promise<T> {
      return {} as T
    },
  }
  const stream = { submit: async (_stream: string, prompt: string) => void pasted.push(prompt) }
  const send = (args: Record<string, unknown>, streams?: { get(id: string): unknown }) =>
    fresh.runTabSend(
      { api, areaOps: terminalOps({} as TerminalOpDeps) } as never,
      { taskId: TASK, tabId: "tab-1", prompt: "blue", once: "k1", ...args },
      streams as never,
    )
  return { send, verbs, pasted, attached: { get: () => stream } }
}

function live(ask: string | null): void {
  const path = headlessLivePath(TASK, "tab-1")
  mkdirSync(dirname(path), { recursive: true })
  const card = ask && { id: ask, title: "Which?", body: [], options: [], question: true }
  writeFileSync(
    path,
    JSON.stringify({
      pid: process.pid,
      engine: "claude",
      working: true,
      followUps: true,
      defersCards: true,
      ask: card,
    }),
  )
}

const control = () => {
  const path = headlessControlPath(TASK, "tab-1")
  return existsSync(path) ? readFileSync(path, "utf8").trim().split("\n").filter(Boolean) : []
}

test("an answer that arrived is not reported as unsent when the page sends it again to a restarted bridge", async () => {
  live("A")
  expect(await (await bridge()).send({ ask: "A" })).toMatchObject({ delivered: true })
  const reached = control().length
  live("B")
  expect(await (await bridge()).send({ ask: "A" })).toMatchObject({ delivered: true })
  expect(control()).toHaveLength(reached)
})

test("a follow-up sent again to a restarted bridge waits once, not twice", async () => {
  live(null)
  const args = { ask: "", followUp: true }
  expect(await (await bridge()).send(args)).toEqual({ delivered: true, followUp: "k1" })
  expect(await (await bridge()).send(args)).toEqual({ delivered: true, followUp: "k1" })
  expect(control()).toHaveLength(1)
})

test("a message whose bridge stopped halfway is reported as unknown, never as unsent, and is not repeated", async () => {
  live(null)
  const args = { ask: "", followUp: true }
  claimSend("bridge", "k1")
  noteSend("bridge", "k1", { step: "direct" })
  await expect((await bridge()).send(args)).rejects.toMatchObject({ code: "UNCONFIRMED", detail: { spent: true } })
  expect(control()).toEqual([])
})

test("a message already on its way to the daemon goes back to the daemon, not into the terminal as well", async () => {
  claimSend("bridge", "k1")
  noteSend("bridge", "k1", { step: "verb" })
  const again = await bridge()
  expect(await again.send({ terminalEngine: "codex" }, again.attached)).toEqual({ delivered: true })
  expect([again.pasted, again.verbs.length]).toEqual([[], 1])
})

test("a daemon that restarts during a send is asked again about that same message", async () => {
  const asked: { once?: string; again?: boolean }[] = []
  const client = (last: () => unknown) =>
    ({
      request: async (_name: string, payload: { once?: string; again?: boolean }) => {
        asked.push({ once: payload.once, again: payload.again })
        if (asked.length === 1) throw new Error("daemon connection closed")
        return last()
      },
    }) as never
  const send = (last: () => unknown) =>
    createBridgeApi(client(last), undefined, 0).verb("send", ["--task-id=t", "--prompt=hi"], undefined, "k1")
  await expect(send(() => ({ ok: true }))).rejects.toMatchObject({ code: "UNCONFIRMED" })
  asked.length = 0
  const waits = createBridgeApi(
    client(() => ({ ok: true, result: { delivered: true } })),
    undefined,
    5000,
  )
  expect(await waits.verb<object>("send", ["--task-id=t", "--prompt=hi"], undefined, "k1")).toEqual({ delivered: true })
  expect(asked).toEqual([
    { once: "k1", again: undefined },
    { once: "k1", again: true },
  ])
})

test("a refusal is not kept: the same message can be sent once the question is right", async () => {
  live("B")
  await expect((await bridge()).send({ ask: "A" })).rejects.toMatchObject({ code: "QUESTION_CHANGED" })
  expect(await (await bridge()).send({ ask: "B" })).toEqual({ delivered: true })
  expect(control()).toHaveLength(1)
})

test("a prompt typed into an attached terminal is not typed again by a restarted bridge", async () => {
  const [first, second] = [await bridge(), await bridge()]
  const args = { terminalEngine: "codex" }
  expect(await first.send(args, first.attached)).toEqual({ delivered: true })
  expect(await second.send(args, second.attached)).toEqual({ delivered: true })
  expect(await (await bridge()).send(args)).toEqual({ delivered: true })
  expect([...first.pasted, ...second.pasted]).toEqual(["blue"])
  expect(second.verbs).toEqual([])
})
