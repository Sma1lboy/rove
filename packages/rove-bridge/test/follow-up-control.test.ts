import { expect, test } from "bun:test"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { type FollowUpQueue, followUps } from "@sma1lboy/rove-core/engine/headless/follow-ups.ts"
import { handOver } from "@sma1lboy/rove-core/engine/headless/hand-over.ts"
import {
  type HeadlessControl,
  type HeadlessFollowUpAck,
  type HeadlessLive,
  headlessControlPath,
  headlessLivePath,
  readHeadlessLive,
} from "@sma1lboy/rove-core/engine/headless/live.ts"
import { type TerminalOpDeps, terminalOps } from "../src/ops/session/terminal.ts"
import { ownHome } from "./own-home.ts"
import { isolateTaskOpDeps } from "./task-ops-harness.ts"

isolateTaskOpDeps()
ownHome()

const TASK = "01M4756MVZKGC84R07M659BEJW"
const TAB = "tab-1"
const OPS = terminalOps({} as TerminalOpDeps)

interface Host {
  add(id: string, text: string): void
  stop(): void
}

function host(old = false): Host {
  const livePath = headlessLivePath(TASK, TAB)
  const controlPath = headlessControlPath(TASK, TAB)
  mkdirSync(dirname(livePath), { recursive: true })
  let live: HeadlessLive = {
    pid: process.pid,
    engine: "claude",
    working: true,
    followUps: true,
    followUpsKept: true,
    mode: null,
    modes: [],
    text: "",
    settled: "",
    tool: null,
    ask: null,
    ...(old ? {} : { followUpsWaiting: [], followUpAcks: [] }),
  }
  const write = () => writeFileSync(livePath, JSON.stringify(live))
  const ack = (one: HeadlessFollowUpAck) => {
    live = { ...live, followUpAcks: [...(live.followUpAcks ?? []).slice(1 - 50), one] }
  }
  const pending: FollowUpQueue = followUps(
    () => true,
    () => {},
    () => {},
    null,
    (waiting) => {
      if (old) return
      live = { ...live, followUpsWaiting: waiting }
      write()
    },
  )
  write()
  let seen = 0
  const handle = async (line: string) => {
    const got = JSON.parse(line) as HeadlessControl
    if (got.op === "follow-up") {
      if (!pending.add(got.id, got.text)) return
      live = { ...live, took: [...(live.took ?? []).slice(1 - 50), { id: got.id }] }
      write()
    } else if (got.op === "send-now") {
      const outcome = await pending.now(got.id)
      if (!got.token) return
      ack({
        token: got.token,
        ok: outcome === "now",
        ...(outcome === "now" ? {} : { reason: outcome === "sending" ? "sending" : "not-found" }),
      })
      write()
    } else if (got.op === "cancel-follow-up") {
      const outcome = await pending.cancel(got.id)
      ack({ token: got.token, ok: outcome.ok, ...(outcome.ok ? {} : { reason: outcome.reason }) })
      write()
    }
  }
  const timer = setInterval(() => {
    if (!existsSync(controlPath)) return
    const lines = readFileSync(controlPath, "utf8").split("\n").filter(Boolean)
    for (; seen < lines.length; seen++) void handle(lines[seen] as string)
  }, 2)
  timer.unref?.()
  return {
    add: (id, text) => void pending.add(id, text),
    stop: () => clearInterval(timer),
  }
}

const cancel = (id: string) =>
  OPS["queue.cancel"]?.run({ taskId: TASK, tabId: TAB, id, followUp: true }, { api: {} } as never) as Promise<unknown>

const sendNow = (followUp: string) =>
  OPS["tab.interrupt"]?.run({ taskId: TASK, tabId: TAB, followUp }, { api: {} } as never) as Promise<unknown>

test("a cancel and a send-now on a live bot's follow-up get one answer each", async () => {
  const h = host()
  try {
    h.add("k1", "blue")
    h.add("k2", "green")
    expect(await cancel("k1")).toEqual({ cancelled: true })
    expect(await cancel("k1")).toEqual({ cancelled: false, reason: "not-found" })
    expect(await sendNow("k2")).toEqual({ sending: true })
    expect(await sendNow("k2")).toEqual({ sending: false, reason: "sending" })
    expect(await cancel("k2")).toEqual({ cancelled: false, reason: "sending" })
    const live = readHeadlessLive(headlessLivePath(TASK, TAB))
    expect(live?.followUpsWaiting?.map((one) => [one.id, one.sending === true])).toEqual([["k2", true]])
  } finally {
    h.stop()
  }
})

test("two devices operating on one waiting message: one wins, the other is told", async () => {
  const h = host()
  try {
    h.add("k1", "blue")
    const cancels = await Promise.all([cancel("k1"), cancel("k1")])
    expect(cancels).toContainEqual({ cancelled: true })
    expect(cancels).toContainEqual({ cancelled: false, reason: "not-found" })
    h.add("k2", "green")
    const nows = await Promise.all([sendNow("k2"), sendNow("k2")])
    expect(nows).toContainEqual({ sending: true })
    expect(nows).toContainEqual({ sending: false, reason: "sending" })
  } finally {
    h.stop()
  }
})

test("an older bot host without the waiting list still takes send-now and leaves cancel to the stopped-host file", async () => {
  const h = host(true)
  try {
    h.add("k1", "blue")
    expect(await sendNow("k1")).toEqual({})
    const lines = readFileSync(headlessControlPath(TASK, TAB), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as unknown)
    expect(lines).toContainEqual({ op: "send-now", id: "k1" })
    expect(await cancel("k1")).toEqual({ cancelled: false })
  } finally {
    h.stop()
  }
})

test("messages sent in quick succession reach the bot in the order they were sent", async () => {
  const h = host()
  try {
    const ids = Array.from({ length: 8 }, (_, n) => `m${n}`)
    const sent = ids.map((id) => handOver(TASK, TAB, { op: "follow-up", id, text: id }))
    expect(await Promise.all(sent)).toEqual(ids.map(() => "taken"))
    expect(readHeadlessLive(headlessLivePath(TASK, TAB))?.followUpsWaiting?.map((one) => one.id)).toEqual(ids)
  } finally {
    h.stop()
  }
})
