import { expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { join } from "node:path"
import type { GateRow, TaskRow } from "rove-bridge/protocol"
import {
  ACCS,
  EMPTY_WORKER_HOLD,
  HAIRS,
  WORKER_HOLD_MS,
  botAction,
  botActiveWorkers,
  botAvatar,
  botFamily,
  botHidden,
  botNeedsCount,
  botOwners,
  botPanelWorkers,
  dropQuietTurns,
  openAsks,
  stepWorkerHold,
  workerGlyphStatus,
} from "../src/bots/bots.ts"
import { en, zh } from "../src/i18n/bots.ts"
import { EMPTY, type Entry, type RawMessage, addPage, visibleEntries } from "../src/transcript/transcript-data.ts"

test("every bot hair and accessory part has a webp asset and en/zh labels", () => {
  const partsDir = join(import.meta.dir, "..", "src", "bot-avatars", "parts")
  const enBots = en.bots as Record<string, string>
  const zhBots = zh.bots as Record<string, string>
  for (const hair of HAIRS) {
    expect(existsSync(join(partsDir, `hair-${hair}.webp`))).toBe(true)
    expect(enBots[`part_${hair}`]?.trim()).toBeTruthy()
    expect(zhBots[`part_${hair}`]?.trim()).toBeTruthy()
  }
  for (const acc of ACCS) {
    expect(existsSync(join(partsDir, `acc-${acc}.webp`))).toBe(true)
    expect(enBots[`part_${acc}`]?.trim()).toBeTruthy()
    expect(zhBots[`part_${acc}`]?.trim()).toBeTruthy()
  }
})

test("a bot's avatar follows what it is doing", () => {
  expect(botAction("running")).toBe("working")
  expect(botAction("running", 1)).toBe("waiting")
  expect(botAction("needs-input")).toBe("waiting")
  expect(botAction("unseen")).toBe("done")
  expect(botAction(undefined)).toBe("idle")
  const bot = { repo: "rove" }
  expect(botAvatar(bot)).toEndWith(".png")
  expect(botAvatar(bot, "working")).toEndWith("-working.webp")
})

test("check-ins and a reply that is only the quiet mark stay out of the chat", () => {
  const routine = '[ROVE ROUTINE] "Alfred check-in" run #3 — when done, report\n\n[check-in] Nobody wrote this'
  expect(botHidden({ role: "user", text: routine })).toBe(true)
  expect(botHidden({ role: "user", text: "[wake] hello" })).toBe(true)
  expect(botHidden({ role: "user", text: "what is new?" })).toBe(false)
  expect(botHidden({ role: "assistant", text: " [quiet]\n" })).toBe(true)
  expect(botHidden({ role: "assistant", text: "[quiet] but the build is red" })).toBe(false)
  const via = { connector: "inbox", tokenId: "c1", owner: false, sender: "ci_demo", text: "build 41 passed" } as const
  const forwarded = [
    { index: 0, role: "user", at: "t", text: "[Rove inbox c1 x]", tools: [], via },
    { index: 1, role: "assistant", at: "t", text: "[quiet]", tools: [] },
  ] as Entry[]
  expect(
    dropQuietTurns(forwarded)
      .filter((e) => !botHidden(e))
      .map((e) => e.role),
  ).toEqual(["user"])
})

const makeRow = (id: string, patch: Partial<TaskRow> = {}): TaskRow =>
  ({
    id,
    title: id,
    label: id,
    status: "in_progress",
    deleting: false,
    pr: null,
    report: null,
    rowStatus: { kind: "idle", since: 0 },
    ...patch,
  }) as TaskRow

test("botFamily follows both dispatcherTaskId and parentTaskId, and botActiveWorkers keeps only running tasks", () => {
  const bot = makeRow("BOT-1")
  const tasks = [
    bot,
    makeRow("W-DISPATCHED", { dispatcherTaskId: "BOT-1", rowStatus: { kind: "running", since: 0 } }),
    makeRow("W-CHILD", { parentTaskId: "BOT-1", rowStatus: { kind: "running", since: 0 } }),
    makeRow("W-GRANDCHILD", { dispatcherTaskId: "W-DISPATCHED", rowStatus: { kind: "busy", reason: "job", since: 0 } }),
    makeRow("W-COMPACTING", { dispatcherTaskId: "BOT-1", rowStatus: { kind: "idle", since: 0 } }),
    makeRow("W-IDLE", { dispatcherTaskId: "BOT-1", rowStatus: { kind: "idle", since: 0 } }),
    makeRow("W-UNSEEN", { dispatcherTaskId: "BOT-1", rowStatus: { kind: "unseen", since: 0 } }),
    makeRow("W-ERROR", { dispatcherTaskId: "BOT-1", rowStatus: { kind: "attention", reason: "error", since: 0 } }),
    makeRow("W-DONE", { dispatcherTaskId: "BOT-1", status: "done", rowStatus: { kind: "running", since: 0 } }),
    makeRow("W-CANCELED", { dispatcherTaskId: "BOT-1", status: "canceled", rowStatus: { kind: "running", since: 0 } }),
    makeRow("W-ARCHIVED", { dispatcherTaskId: "BOT-1", archived: true, rowStatus: { kind: "running", since: 0 } }),
    makeRow("W-DELETING", { dispatcherTaskId: "BOT-1", deleting: true, rowStatus: { kind: "running", since: 0 } }),
    makeRow("W-MERGED-IDLE", {
      dispatcherTaskId: "BOT-1",
      pr: { number: 10, lifecycle: "merged", checkState: "passing" },
      report: { summary: "done", at: "2026-12-08T00:00:00Z" },
      rowStatus: { kind: "idle", since: 0 },
    }),
    makeRow("W-MERGED-RUNNING", {
      dispatcherTaskId: "BOT-1",
      pr: { number: 11, lifecycle: "merged", checkState: "passing" },
      rowStatus: { kind: "running", since: 0 },
    }),
    makeRow("OTHER", { rowStatus: { kind: "running", since: 0 } }),
  ]
  const live = { "W-COMPACTING/tab-1": { compacting: true } }
  expect(botFamily(bot, tasks).map((t) => t.id)).not.toContain("OTHER")
  expect(botActiveWorkers(bot, tasks, live).map((t) => t.id)).toEqual([
    "W-DISPATCHED",
    "W-CHILD",
    "W-GRANDCHILD",
    "W-COMPACTING",
    "W-MERGED-RUNNING",
  ])
  expect(workerGlyphStatus(tasks.find((t) => t.id === "W-COMPACTING")!, live)?.kind).toBe("running")
})

test("botPanelWorkers puts running in active, errors and needs-input in Needs you, recent reports in finished, and stopped sessions in the fold", () => {
  const bot = makeRow("BOT-1")
  const tasks = [
    bot,
    makeRow("W-RUNNING", { dispatcherTaskId: "BOT-1", rowStatus: { kind: "running", since: 0 } }),
    makeRow("W-STANDING-IDLE", { dispatcherTaskId: "BOT-1", rowStatus: { kind: "unseen", since: 0 } }),
    makeRow("W-OPEN-PR", {
      dispatcherTaskId: "BOT-1",
      pr: { number: 236, lifecycle: "open", checkState: "passing" },
      rowStatus: { kind: "idle", since: 0 },
    }),
    makeRow("W-MERGED-PR", {
      dispatcherTaskId: "BOT-1",
      pr: { number: 239, lifecycle: "merged", checkState: "passing" },
      report: { summary: "merged", at: "2026-12-08T00:00:00Z" },
      rowStatus: { kind: "idle", since: 0 },
    }),
    makeRow("W-REPORTED", {
      dispatcherTaskId: "BOT-1",
      report: { summary: "ready for review", at: "2026-12-08T00:00:00Z" },
      rowStatus: { kind: "idle", since: 0 },
    }),
    makeRow("W-ERROR", { dispatcherTaskId: "BOT-1", rowStatus: { kind: "attention", reason: "error", since: 0 } }),
    makeRow("W-DEAD", { dispatcherTaskId: "BOT-1", rowStatus: { kind: "attention", reason: "dead", since: 0 } }),
    makeRow("W-RATE", {
      dispatcherTaskId: "BOT-1",
      rowStatus: { kind: "attention", reason: "rate_limited", autoResumes: true, since: 0 },
    }),
    makeRow("W-STATUS-ERR", { dispatcherTaskId: "BOT-1", status: "error", rowStatus: { kind: "idle", since: 0 } }),
    makeRow("W-GATE-WAIT", { dispatcherTaskId: "BOT-1", rowStatus: { kind: "needs-input", since: 0 } }),
    makeRow("W-PERM-WAIT", { dispatcherTaskId: "BOT-1", rowStatus: { kind: "needs-input", since: 0 } }),
  ]
  const gates = [
    { id: "g-1", taskId: "W-GATE-WAIT", status: "open", question: "Merge?", options: [] } as unknown as GateRow,
  ]
  const panel = botPanelWorkers(bot, tasks, gates, undefined, Date.parse("2026-12-08T06:00:00Z"))
  expect(openAsks(bot, tasks, gates).map((g) => g.taskId)).toEqual(["W-GATE-WAIT"])
  expect(panel.active.map((t) => t.id)).toEqual(["W-RUNNING"])
  expect(panel.needs.map((t) => t.id)).toEqual(["W-ERROR", "W-DEAD", "W-RATE", "W-STATUS-ERR", "W-PERM-WAIT"])
  expect(panel.stopped.map((t) => t.id)).toEqual(["W-STANDING-IDLE", "W-OPEN-PR"])
  expect(panel.finished.map((t) => t.id)).toEqual(["W-MERGED-PR", "W-REPORTED"])
  const dayLater = botPanelWorkers(bot, tasks, gates, undefined, Date.parse("2026-12-09T06:00:00Z"))
  expect(dayLater.finished).toEqual([])
  expect(dayLater.stopped.map((t) => t.id)).toEqual(["W-STANDING-IDLE", "W-OPEN-PR", "W-REPORTED"])
  expect(workerGlyphStatus(tasks.find((t) => t.id === "W-STATUS-ERR")!)?.kind).toBe("attention")
  expect(botNeedsCount(bot, tasks, gates)).toBe(1 + panel.needs.length)
})

test("stepWorkerHold absorbs brief running-to-idle jitter and marks only newly arrived rows as fresh", () => {
  const w1Run = makeRow("W-1", { dispatcherTaskId: "BOT-1", rowStatus: { kind: "running", since: 0 } })
  const w2Run = makeRow("W-2", { dispatcherTaskId: "BOT-1", rowStatus: { kind: "running", since: 0 } })
  const w2Idle = makeRow("W-2", {
    dispatcherTaskId: "BOT-1",
    pr: { number: 99, lifecycle: "open", checkState: "passing" },
    rowStatus: { kind: "idle", since: 0 },
  })

  const s0 = stepWorkerHold(EMPTY_WORKER_HOLD, [w1Run], [w1Run], 1000)
  expect(s0.visible.map((r) => r.id)).toEqual(["W-1"])
  expect(s0.arrived).toEqual([])
  expect(s0.nextExpiry).toBeNull()

  const s1 = stepWorkerHold(s0.state, [w1Run, w2Run], [w1Run, w2Run], 2000)
  expect(s1.visible.map((r) => r.id)).toEqual(["W-1", "W-2"])
  expect(s1.arrived).toEqual(["W-2"])

  const s2 = stepWorkerHold(s1.state, [w1Run], [w1Run, w2Idle], 3000)
  expect(s2.visible.map((r) => r.id)).toEqual(["W-1", "W-2"])
  expect(s2.nextExpiry).toBe(3000 + WORKER_HOLD_MS)

  const s3 = stepWorkerHold(s2.state, [w1Run, w2Run], [w1Run, w2Run], 4000)
  expect(s3.visible.map((r) => r.id)).toEqual(["W-1", "W-2"])
  expect(s3.arrived).toEqual([])
  expect(s3.nextExpiry).toBeNull()

  const s4 = stepWorkerHold(s3.state, [w1Run], [w1Run, w2Idle], 5000)
  expect(s4.visible.map((r) => r.id)).toEqual(["W-1", "W-2"])
  const s5 = stepWorkerHold(s4.state, [w1Run], [w1Run, w2Idle], 5000 + WORKER_HOLD_MS)
  expect(s5.visible.map((r) => r.id)).toEqual(["W-1"])
  expect(s5.nextExpiry).toBeNull()

  const w1Error = makeRow("W-1", {
    dispatcherTaskId: "BOT-1",
    rowStatus: { kind: "attention", reason: "dead", since: 0 },
  })
  const s6 = stepWorkerHold(s5.state, [], [w1Error], 9000)
  expect(s6.visible).toEqual([])
})

test("botOwners maps each live bot and every worker under it to that bot", () => {
  const bot = makeRow("BOT-1", { connector: "bot" })
  const gone = makeRow("BOT-OLD", { connector: "bot", archived: true })
  const tasks = [
    bot,
    gone,
    makeRow("W-1", { dispatcherTaskId: "BOT-1" }),
    makeRow("W-1a", { parentTaskId: "W-1" }),
    makeRow("W-OLD", { dispatcherTaskId: "BOT-OLD" }),
    makeRow("SOLO"),
  ]
  const owners = botOwners(tasks)
  expect([...owners].map(([id, owner]) => [id, owner.id])).toEqual([
    ["BOT-1", "BOT-1"],
    ["W-1", "BOT-1"],
    ["W-1a", "BOT-1"],
  ])
})

test("a turn the bot started on its own schedule and closed with only the quiet mark leaves nothing in the chat", () => {
  const you = (text: string) => ({ role: "user", timestamp: "t", blocks: [{ type: "text", text }] })
  const say = (text: string, scheduled?: true) => ({
    role: "assistant",
    timestamp: "t",
    blocks: [{ type: "text", text }],
    ...(scheduled && { scheduled }),
  })
  const think = { role: "assistant", timestamp: "t", blocks: [{ type: "thinking", text: "hm" }], scheduled: true }
  const run = (callId: string) => [
    {
      role: "assistant",
      timestamp: "t",
      blocks: [{ type: "tool_call", callId, name: "Bash", input: { command: "rove api context" } }],
    },
    { role: "user", timestamp: "t", blocks: [{ type: "tool_result", callId, output: "ok" }] },
  ]
  const rows = (messages: object[]) =>
    visibleEntries(addPage(EMPTY, messages as RawMessage[], 0)).map(
      (e) => e.text || e.tools.map((t) => t.callId).join(),
    )
  expect(
    rows([you("hi"), say("hello"), think, ...run("a"), say("[quiet]"), think, ...run("b"), say("[quiet]")]),
  ).toEqual(["hi", "hello"])
  expect(rows([think, ...run("a"), say("PR #3700 went red, I sent it back")])).toEqual([
    "a",
    "PR #3700 went red, I sent it back",
  ])
  expect(rows([think, ...run("a")])).toEqual(["a"])
  const peer = you("[ROVE PEER] from task 01X (skill)\n\nmerged")
  expect(rows([think, ...run("a"), say("[quiet]"), peer, say("Merged and on the preview")])).toEqual([
    "merged",
    "Merged and on the preview",
  ])
  expect(rows([you("check the repo"), ...run("a"), say("[quiet]")])).toEqual(["check the repo", "a"])
})
