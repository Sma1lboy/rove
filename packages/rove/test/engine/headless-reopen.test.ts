import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { headlessLivePath } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { openedConversation } from "@sma1lboy/rove-core/engine/headless/opened.ts"
import { openConversation } from "@sma1lboy/rove-core/engine/headless/reopen.ts"
import { sessionTimers, timersWaiting } from "@sma1lboy/rove-core/engine/session/session-timers.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import { chatMovedAt } from "@sma1lboy/rove-daemon/daemon/automations/owner-activity.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const held = new Error("thread T-1 already has an active writer")
const host = { note: () => {} }
const quick = { againMs: 1, heldMs: 200 }

describe("reopening a bot's conversation", () => {
  it("waits for the engine that still holds it, then opens the same one", async () => {
    const asked: (string | undefined)[] = []
    const open = async (id?: string) => {
      asked.push(id)
      if (asked.length < 4) throw held
    }
    await openConversation(host, open, "T-1", async () => "/saved.jsonl", quick)
    expect(asked).toEqual(["T-1", "T-1", "T-1", "T-1"])
  })

  it("fails and starts no new one when a saved conversation cannot be opened", async () => {
    const asked: (string | undefined)[] = []
    const open = async (id?: string) => {
      asked.push(id)
      throw held
    }
    await expect(
      openConversation(host, open, "T-1", async () => "/saved.jsonl", { againMs: 1, heldMs: 5 }),
    ).rejects.toThrow(/T-1.*active writer.*kept/)
    expect(asked).not.toContain(undefined)
  })

  it("starts a new one only when nothing was ever saved", async () => {
    const asked: (string | undefined)[] = []
    const open = async (id?: string) => {
      asked.push(id)
      if (id) throw new Error("no rollout found")
    }
    await openConversation(host, open, "T-1", async () => null, quick)
    expect(asked).toEqual(["T-1", undefined])
  })
})

describe("what a bot's engine says it opened", () => {
  let home: string
  const write = (live: object) => {
    const path = headlessLivePath("t1", "tab-1")
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, JSON.stringify(live))
  }
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "rove-opened-"))
    vi.stubEnv("ROVE_HOME_DIR", home)
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    rmSync(home, { recursive: true, force: true })
  })
  const gone = 2 ** 30

  it("is the conversation it reports, and a failed start is told apart from what the last engine left", async () => {
    write({ pid: process.pid, sessionId: "T-2" })
    expect(await openedConversation("t1", "tab-1", "T-1", undefined)).toBe("T-2")
    write({ pid: gone, error: "could not reopen" })
    await expect(openedConversation("t1", "tab-1", "T-1", 1)).rejects.toThrow("could not reopen")
    await expect(openedConversation("t1", "tab-1", "T-1", gone, { openMs: 150 })).rejects.toThrow("in time")
  })

  it("keeps the time the chat last moved, whatever else is written, and counts a running turn as moving", () => {
    write({ pid: 1, movedAt: 5_000 })
    expect(chatMovedAt("t1", "tab-1", home)).toBe(5_000)
    write({ pid: 1, movedAt: 5_000, working: true })
    expect(chatMovedAt("t1", "tab-1", home)).toBeGreaterThan(Date.now() - 60_000)
  })
})

describe("timers a Claude conversation set for itself", () => {
  const T = Date.parse("2026-12-25T10:00:00Z")
  const call = (name: string, input: object, callId = name, at = T): Message =>
    ({
      role: "assistant",
      timestamp: new Date(at).toISOString(),
      blocks: [{ type: "tool_call", callId, name, input }],
    }) as unknown as Message
  const result = (callId: string, output: string): Message =>
    ({
      role: "user",
      timestamp: new Date(T).toISOString(),
      blocks: [{ type: "tool_result", callId, output, isError: false }],
    }) as unknown as Message

  it("wait until they are deleted or have run", () => {
    const made = [call("CronCreate", { cron: "*/5 * * * *", prompt: "x" }), result("CronCreate", "Scheduled job ab12")]
    expect(timersWaiting(made, 0, T + 1000)).toBe(true)
    expect(timersWaiting(made, T + 1, T + 1000)).toBe(false)
    expect(timersWaiting([...made, call("CronDelete", { id: "ab12" })], 0, T + 1000)).toBe(false)
    const once = [call("CronCreate", { cron: "* * * * *", prompt: "x", recurring: false })]
    expect(timersWaiting(once, 0, T + 1000)).toBe(true)
    expect(timersWaiting(once, 0, T + 120_000)).toBe(false)
    const wake = [call("ScheduleWakeup", { delaySeconds: 600 })]
    expect(timersWaiting(wake, 0, T + 599_000)).toBe(true)
    expect(timersWaiting(wake, 0, T + 601_000)).toBe(false)
  })

  it("are found in the conversation file", async () => {
    const home = mkdtempSync(join(tmpdir(), "rove-session-timers-"))
    vi.stubEnv("CLAUDE_CONFIG_DIR", home)
    try {
      const project = join(home, "projects", "-work")
      mkdirSync(project, { recursive: true })
      const line = (role: string, content: object) =>
        `${JSON.stringify({ type: role, uuid: role + Math.random(), sessionId: "s1", timestamp: new Date(T).toISOString(), message: { role, content: [content] } })}\n`
      const file = join(project, "s1.jsonl")
      const input = { cron: "17 4 1 1 *", prompt: "x", recurring: true }
      writeFileSync(
        file,
        line("assistant", { type: "tool_use", id: "c1", name: "CronCreate", input }) +
          line("user", { type: "tool_result", tool_use_id: "c1", content: "Scheduled 02e8a541" }),
      )
      expect(await sessionTimers("claude", "s1", 0)).toBe(true)
      appendFileSync(
        file,
        line("assistant", { type: "tool_use", id: "c2", name: "CronDelete", input: { id: "02e8a541" } }),
      )
      expect(await sessionTimers("claude", "s1", 0)).toBe(false)
    } finally {
      vi.unstubAllEnvs()
      rmSync(home, { recursive: true, force: true })
    }
  })
})
