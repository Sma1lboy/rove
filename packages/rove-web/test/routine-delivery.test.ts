import { expect, test } from "bun:test"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { deliveryBot, deliveryTab } from "../src/routines-data.ts"

const bot = { id: "b", label: "Alfred", connector: "bot" } as TaskRow
const target = { kind: "existing-tab" as const, taskId: bot.id, tabId: "tab-3" }
const tabs = [
  { id: "tab-1", kind: "shell" },
  { id: "tab-2", kind: "engine" },
  { id: "tab-3", kind: "engine" },
] as TabRow[]

test("a bound bot delivery never substitutes a different tab or a bot with the same name", () => {
  const other = { ...bot, id: "other" }
  expect(deliveryBot({ target }, [other, bot])).toBe(bot)
  expect(deliveryBot({ target }, [other])).toBeUndefined()
  expect(deliveryTab(tabs, target.tabId)).toBe("tab-3")
  expect(deliveryTab(tabs.slice(0, 2), target.tabId)).toBeUndefined()
  expect(deliveryTab(tabs, "tab-1")).toBeUndefined()
})

test("standing bot deliveries use the bot engine and never prepare missing workspaces", () => {
  const routine = { persistentSession: true, sessionTaskId: bot.id }
  expect(deliveryBot(routine, [bot])).toBe(bot)
  expect(deliveryTab(tabs)).toBe("tab-2")
  expect(deliveryTab([])).toBeUndefined()
  expect(deliveryBot({ sessionTaskId: bot.id }, [bot])).toBeUndefined()
  for (const row of [
    { ...bot, connector: undefined },
    { ...bot, deleting: true },
    { ...bot, noWorktree: true as const },
  ]) {
    expect(deliveryBot(routine, [row])).toBeUndefined()
  }
})
