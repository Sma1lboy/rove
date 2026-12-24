import { expect, test } from "bun:test"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { botNoticeTab, newBotReplies, openNotice } from "../src/bots/bot-notice.ts"
import type { AppModel } from "../src/model.ts"

const status = {
  kind: "unseen",
  state: "turn_complete",
  since: 22,
  alive: true,
  restored: false,
  tracked: true,
} as const
const bot: TaskRow = {
  id: "Yuzu",
  title: "Yuzu",
  label: "Yuzu",
  branch: "",
  repo: "/bots/yuzu",
  kind: "task",
  status: "in_progress",
  group: "idle",
  rank: 0,
  engine: null,
  pr: null,
  report: null,
  deleting: false,
  connector: "bot",
  activity: { state: "turn_complete", since: 22, forMs: 0 },
  rowStatus: status,
  tabStatus: { "tab-1": { ...status, since: 11 }, "tab-2": status },
}
const tabs = ["tab-1", "tab-2"].map((id) => ({ id, kind: "engine", alive: true }) as TabRow)

function open(tasks: TaskRow[], available: TabRow[], tabId: string | undefined) {
  const selected: [string, string | null][] = []
  const model = {
    tasks: { get: () => ({ tasks: tasks.filter((task) => !task.machine) }) },
    remote: { get: () => tasks.filter((task) => task.machine) },
    tabs: { get: () => ({ Yuzu: available }) },
    select: (id: string, tab: string | null) => selected.push([id, tab]),
  } as unknown as AppModel
  openNotice(model, bot.id, tabId)
  return selected
}

test("Open stays on the notifying engine after the other live tab changes", () => {
  const target = botNoticeTab(bot, tabs)
  const later = {
    ...bot,
    rowStatus: { ...status, since: 33 },
    tabStatus: { ...bot.tabStatus, "tab-1": { ...status, since: 33 } },
  }
  expect(open([later], tabs, target)).toEqual([["Yuzu", "tab-2"]])
})

test("Open works for a session on another computer", () => {
  const far = { ...bot, machine: { id: "mac", label: "mac" } }
  expect(open([far], tabs, "tab-2")).toEqual([["Yuzu", "tab-2"]])
})

test("a late click cannot reopen a hidden bot, and a closed tab opens the bot's default tab", () => {
  const target = botNoticeTab(bot, tabs)
  expect(open([], tabs, target)).toEqual([])
  for (const patch of [{ archived: true }, { deleting: true }]) {
    expect(open([{ ...bot, ...patch }], tabs, target)).toEqual([])
  }
  expect(open([bot], tabs.slice(0, 1), target)).toEqual([["Yuzu", null]])
})

test("unknown multi-tab destinations stay unresolved while a single engine is unambiguous", () => {
  const old = { ...bot, rowStatus: undefined, tabStatus: undefined }
  expect(botNoticeTab(old, tabs)).toBeUndefined()
  expect(botNoticeTab(old, tabs.slice(1))).toBe("tab-2")
  const tied = { ...bot, tabStatus: { "tab-1": status, "tab-2": status } }
  expect(open([tied], tabs, botNoticeTab(tied, tabs))).toEqual([["Yuzu", null]])
})

test("two bot tabs completing in one snapshot each surface once, even while another tab is running", () => {
  const running = { ...status, kind: "running" as const, state: "running" as const, since: 5 }
  const before = { ...bot, tabStatus: { "tab-1": running, "tab-2": running } }
  expect(newBotReplies(undefined, bot, tabs)).toBeUndefined()
  expect(newBotReplies(before, bot, tabs)).toEqual(["tab-1", "tab-2"])
  expect(newBotReplies(bot, bot, tabs)).toEqual([])
  const partial = { ...before, tabStatus: { ...before.tabStatus, "tab-2": status } }
  expect(newBotReplies(before, partial, tabs)).toEqual(["tab-2"])
  expect(newBotReplies(partial, bot, tabs)).toEqual(["tab-1"])
  expect(newBotReplies(before, bot, tabs.slice(0, 1))).toEqual(["tab-1"])
  expect(newBotReplies(before, { ...bot, routine: true }, tabs)).toBeUndefined()
})
