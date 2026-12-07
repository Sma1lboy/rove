import { expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { join } from "node:path"
import type { TaskRow } from "rove-bridge/protocol"
import { ACCS, HAIRS, botAction, botActiveWorkers, botAvatar, botFamily, botHidden } from "../src/bots.ts"
import { en, zh } from "../src/i18n/bots.ts"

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
})

test("botFamily follows both dispatcherTaskId and parentTaskId, and botActiveWorkers excludes finished tasks", () => {
  const row = (id: string, patch: Partial<TaskRow> = {}): TaskRow =>
    ({ id, title: id, label: id, status: "in_progress", deleting: false, pr: null, ...patch }) as TaskRow
  const bot = row("BOT-1")
  const tasks = [
    bot,
    row("W-DISPATCHED", { dispatcherTaskId: "BOT-1" }),
    row("W-CHILD", { parentTaskId: "BOT-1" }),
    row("W-GRANDCHILD", { dispatcherTaskId: "W-DISPATCHED" }),
    row("W-DONE", { dispatcherTaskId: "BOT-1", status: "done" }),
    row("W-CANCELED", { dispatcherTaskId: "BOT-1", status: "canceled" }),
    row("W-ARCHIVED", { dispatcherTaskId: "BOT-1", archived: true }),
    row("W-DELETING", { dispatcherTaskId: "BOT-1", deleting: true }),
    row("W-MERGED", {
      dispatcherTaskId: "BOT-1",
      pr: { number: 10, lifecycle: "merged", checkState: "passing" },
      rowStatus: { kind: "idle", since: 0 },
    }),
    row("OTHER"),
  ]
  expect(botFamily(bot, tasks).map((t) => t.id)).toEqual([
    "W-DISPATCHED",
    "W-CHILD",
    "W-GRANDCHILD",
    "W-DONE",
    "W-CANCELED",
    "W-ARCHIVED",
    "W-DELETING",
    "W-MERGED",
  ])
  expect(botActiveWorkers(bot, tasks).map((t) => t.id)).toEqual(["W-DISPATCHED", "W-CHILD", "W-GRANDCHILD"])
})
