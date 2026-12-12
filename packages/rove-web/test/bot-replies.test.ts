import { expect, test } from "bun:test"
import type { AttentionRow, TaskRow, TasksPayload } from "rove-bridge/protocol"
import { botChatShortcut, listedBotTab } from "../src/bot-replies.ts"

const bot = (id: string) => ({ id, label: id, connector: "bot" }) as TaskRow
const turn = (taskId: string, at: number, tabId: string | null = "tab-1"): AttentionRow => ({
  taskId,
  tabId,
  at,
  state: "turn_complete",
  unread: true,
})
const current = { taskId: "April", tabId: "tab-1" }
const engines = ["tab-1", "tab-2"].map((id) => ({ id, kind: "engine" as const }))
const tabs = { April: engines, June: engines }
const snap = (attention: AttentionRow[]): TasksPayload => ({
  tasks: [bot("April"), bot("May"), bot("June")],
  attention,
  gates: [],
})

test("phone opens the oldest other unread bot conversation at its original tab, then advances on a read snapshot", () => {
  const may = turn("May", 20)
  const june = turn("June", 10, "tab-2")
  const pending = snap([may, june, turn("April", 5)])
  expect(botChatShortcut(pending, tabs, current)).toMatchObject({
    count: 2,
    next: { bot: { id: "June" }, tabId: "tab-2" },
  })
  const remaining = snap([may, { ...june, unread: false }])
  expect(botChatShortcut(remaining, tabs, { taskId: "June", tabId: "tab-2" })).toMatchObject({
    count: 1,
    next: { bot: { id: "May" } },
  })
  expect(botChatShortcut(snap([{ ...may, unread: false }]), tabs, current)).toEqual({ count: 0, next: undefined })
  expect(botChatShortcut(snap([turn("May", 30)]), tabs, current).count).toBe(1)
})

test("phone counts distinct conversations, including a second engine on the current bot", () => {
  const result = botChatShortcut(snap([turn("April", 1, "tab-2"), turn("June", 2), turn("June", 3)]), tabs, current)
  expect(result).toMatchObject({ count: 2, next: { bot: { id: "April" }, tabId: "tab-2" } })
})

test("hidden bots, workers, stale tabs, later, errors and decisions never appear as unread chats", () => {
  const payload = snap([
    turn("Hidden", 1),
    turn("Routine", 9),
    { ...turn("June", 10), state: "routine_failed", automationId: "daily" },
    turn("Worker", 2),
    turn("June", 3, "closed"),
    turn("Deleted", 4),
    turn("April", 5, "shell"),
    { ...turn("May", 6), later: true },
    { ...turn("June", 7), state: "error" },
    { ...turn("June", 8), state: "decision_needed" },
  ])
  const result = botChatShortcut(
    {
      ...payload,
      tasks: [
        ...payload.tasks,
        { ...bot("Routine"), routine: true },
        { ...bot("Worker"), connector: undefined, parentTaskId: "April" },
        { ...bot("Deleted"), deleting: true },
      ],
      archived: [{ ...bot("Hidden"), archived: true }],
    },
    { ...tabs, April: [...engines, { id: "shell", kind: "shell" }] },
    current,
  )
  expect(result).toEqual({ count: 0, next: undefined })
})

test("tabless alerts only navigate when the destination has a single engine", () => {
  const alerts = snap([turn("June", 1, null)])
  expect(botChatShortcut(alerts, tabs, current).count).toBe(0)
  expect(botChatShortcut(alerts, { June: engines.slice(1) }, current).next?.tabId).toBe("tab-2")
})

test("an interrupted draft is available after unread chats, only for its original visible engine", () => {
  const origin = { taskId: "June", tabId: "tab-2" }
  expect(botChatShortcut(snap([turn("May", 5)]), tabs, current, [origin])).toMatchObject({
    next: { bot: { id: "May" } },
    count: 1,
  })
  expect(botChatShortcut(snap([]), tabs, current, [origin])).toMatchObject({
    next: { bot: { id: "June" }, tabId: "tab-2" },
    count: 0,
  })
  expect(botChatShortcut(snap([]), tabs, origin, [origin]).next).toBeUndefined()
  expect(botChatShortcut(snap([]), { June: engines.slice(0, 1) }, current, [origin]).next).toBeUndefined()
  expect(
    botChatShortcut({ ...snap([]), tasks: [bot("April")], archived: [bot("June")] }, tabs, current, [origin]).next,
  ).toBeUndefined()
})

test("a closed or hidden draft does not strand the next interrupted conversation", () => {
  const drafts = [
    { taskId: "Hidden", tabId: "tab-1" },
    { taskId: "June", tabId: "closed" },
    { taskId: "June", tabId: "tab-2" },
  ]
  expect(botChatShortcut(snap([]), tabs, current, drafts)).toMatchObject({
    next: { bot: { id: "June" }, tabId: "tab-2" },
    count: 0,
  })
})

test("a phone list tap follows only that bot’s unread engine, even with another older reply", () => {
  const payload = snap([turn("May", 1), { ...turn("June", 2), unread: false }, turn("June", 3, "tab-2")])
  expect(listedBotTab(payload, tabs, "June")).toBe("tab-2")
  expect(listedBotTab(payload, tabs, "April")).toBeUndefined()
  expect(listedBotTab(payload, { June: engines.slice(0, 1) }, "June")).toBeUndefined()
  expect(listedBotTab({ ...payload, tasks: [{ ...bot("June"), connector: undefined }] }, tabs, "June")).toBeUndefined()
})
