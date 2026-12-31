import { expect, test } from "bun:test"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { followUps, followUpsPath } from "@sma1lboy/rove-core/engine/headless/follow-ups.ts"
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
    localTask: (id: string) => ({ id, vendor: "codex" }),
  }
  const stream = { submit: async (_stream: string, prompt: string) => pasted.push(prompt) > 0 }
  const send = (args: Record<string, unknown>, streams?: { get(id: string): unknown }) =>
    fresh.runTabSend(
      { api, areaOps: terminalOps({} as TerminalOpDeps) } as never,
      { taskId: TASK, tabId: "tab-1", prompt: "blue", once: "k1", ...args },
      streams as never,
    )
  return { send, verbs, pasted, attached: { get: () => stream } }
}

function live(ask: string | null, more: object = {}): void {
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
      ...more,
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

const waiting = (id: string, text: string) =>
  followUps(
    () => true,
    () => {},
    () => {},
    followUpsPath(TASK, "tab-1"),
  ).add(id, text)
const hostStops = () => rmSync(headlessLivePath(TASK, "tab-1"), { force: true })
const FOLLOW_UP = { ask: "", followUp: true }

test("a follow-up its stopped bot still holds is sent once when the page sends it again, not also when the bot is back", async () => {
  live(null)
  await (await bridge()).send(FOLLOW_UP)
  waiting("k1", "blue")
  waiting("k2", "green")
  hostStops()
  const again = await bridge()
  expect(await again.send(FOLLOW_UP)).toEqual({ delivered: true })
  expect(again.verbs).toHaveLength(1)
  expect(JSON.parse(readFileSync(followUpsPath(TASK, "tab-1"), "utf8"))).toMatchObject([{ id: "k2", text: "green" }])
})

test("a follow-up its stopped bot had already started on is reported as unknown, not as delivered", async () => {
  live(null)
  await (await bridge()).send(FOLLOW_UP)
  hostStops()
  const again = await bridge()
  await expect(again.send(FOLLOW_UP)).rejects.toMatchObject({ code: "UNCONFIRMED", detail: { spent: true } })
  expect(again.verbs).toEqual([])
})

test("a follow-up removed in the page is not sent when its stopped bot starts again", async () => {
  waiting("k1", "blue")
  const cancel = () =>
    terminalOps({} as TerminalOpDeps)["queue.cancel"]?.run({ taskId: TASK, tabId: "tab-1", id: "k1", followUp: true }, {
      api: {},
    } as never)
  expect(await cancel()).toEqual({ cancelled: true })
  expect(existsSync(followUpsPath(TASK, "tab-1"))).toBe(false)
  expect(await cancel()).toEqual({ cancelled: false })
})

test("taking a waiting message back again under the same key gives the first answer, for prompts and for follow-ups", async () => {
  const verbs: unknown[][] = []
  const api = {
    localTask: (id: string) => ({ id }),
    verb: async (...args: unknown[]) => {
      verbs.push(args)
      return { cancelled: verbs.length === 1, ...(verbs.length > 1 && { reason: "not-found" }) }
    },
  }
  const ops = terminalOps({} as TerminalOpDeps)
  const cancel = (args: object) => ops["queue.cancel"]?.run({ taskId: TASK, ...args }, { api } as never)
  expect(await Promise.all([cancel({ id: "q-1", token: "a" }), cancel({ id: "q-1", token: "a" })])).toEqual([
    { cancelled: true },
    { cancelled: true },
  ])
  expect(await cancel({ id: "q-1", token: "a" })).toEqual({ cancelled: true })
  expect(verbs).toHaveLength(1)
  expect(await cancel({ id: "q-1", token: "b" })).toMatchObject({ reason: "not-found" })
  waiting("k1", "blue")
  const followUp = { tabId: "tab-1", id: "k1", followUp: true, token: "c" }
  expect(await cancel(followUp)).toEqual({ cancelled: true })
  expect(await cancel(followUp)).toEqual({ cancelled: true })
  claimSend("bridge", "d")
  await expect(cancel({ id: "q-2", token: "d" })).rejects.toMatchObject({
    code: "UNCONFIRMED",
    detail: { spent: true },
  })
})

test("a follow-up is called delivered only when the bot says it has it", async () => {
  live(null, { followUpsKept: true, took: [{ id: "k1" }] })
  expect(await (await bridge()).send(FOLLOW_UP)).toEqual({ delivered: true, followUp: "k1" })
  live(null, { followUpsKept: true })
  const had = control().length
  const cut = (await bridge()).send({ ...FOLLOW_UP, once: "k2" })
  while (control().length === had) await new Promise((resolve) => setTimeout(resolve, 1))
  hostStops()
  await expect(cut).rejects.toMatchObject({ code: "UNCONFIRMED" })
})
