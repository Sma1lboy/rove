import { expect, test } from "bun:test"
import type { AttentionRow, TaskRow, TasksPayload } from "rove-bridge/protocol"
import { unreadBotChats } from "../src/bot-replies.ts"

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
  expect(unreadBotChats(pending, tabs, current)).toMatchObject({
    count: 2,
    next: { bot: { id: "June" }, tabId: "tab-2" },
  })
  const remaining = snap([may, { ...june, unread: false }])
  expect(unreadBotChats(remaining, tabs, { taskId: "June", tabId: "tab-2" })).toMatchObject({
    count: 1,
    next: { bot: { id: "May" } },
  })
  expect(unreadBotChats(snap([{ ...may, unread: false }]), tabs, current)).toEqual({ count: 0, next: undefined })
  expect(unreadBotChats(snap([turn("May", 30)]), tabs, current).count).toBe(1)
})

test("phone counts distinct conversations, including a second engine on the current bot", () => {
  const result = unreadBotChats(snap([turn("April", 1, "tab-2"), turn("June", 2), turn("June", 3)]), tabs, current)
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
  const result = unreadBotChats(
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
  expect(unreadBotChats(alerts, tabs, current).count).toBe(0)
  expect(unreadBotChats(alerts, { June: engines.slice(1) }, current).next?.tabId).toBe("tab-2")
})
