import { expect, test } from "bun:test"
import type { TaskRow, TasksPayload } from "rove-bridge/protocol"
import { nextBotReply } from "../src/bots/bot-replies.ts"

const bot = (id: string, more: Partial<TaskRow> = {}) => ({ id, label: id, connector: "bot", ...more }) as TaskRow
const turn = (taskId: string, tabId: string | undefined, at: number) => ({
  taskId,
  ...(tabId ? { tabId } : {}),
  state: "turn_complete",
  at,
  unread: true,
})
const engines = (...ids: string[]) => ids.map((id) => ({ id, kind: "engine" }))

test("the next bot reply is the oldest unread conversation elsewhere, on its own tab", () => {
  const payload = {
    tasks: [bot("yuzu"), bot("iris"), bot("gone", { archived: true }), { id: "plain" } as TaskRow],
    attention: [
      turn("yuzu", "tab-2", 1),
      turn("iris", undefined, 2),
      turn("gone", "tab-1", 0),
      turn("plain", "tab-1", 0),
    ],
    gates: [],
  } as unknown as TasksPayload
  const tabs = {
    yuzu: engines("tab-1", "tab-2"),
    iris: engines("tab-1"),
    gone: engines("tab-1"),
    plain: engines("tab-1"),
  }
  const none = { taskId: null, tabId: null }
  expect(nextBotReply(payload, tabs, none)).toMatchObject({ bot: { id: "yuzu" }, tabId: "tab-2", count: 2 })
  expect(nextBotReply(payload, tabs, { taskId: "yuzu", tabId: "tab-2" })).toMatchObject({
    bot: { id: "iris" },
    tabId: "tab-1",
    count: 1,
  })
  expect(nextBotReply(payload, tabs, { taskId: "yuzu", tabId: "tab-1" })?.tabId).toBe("tab-2")
  expect(nextBotReply(payload, { ...tabs, yuzu: engines("tab-1") }, none)?.bot.id).toBe("iris")
})
