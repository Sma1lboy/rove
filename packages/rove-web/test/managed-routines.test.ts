import { expect, test } from "bun:test"
import type { Automation } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import { BOT_ROUTINE_TAG } from "../src/bots.ts"
import { openPage } from "../src/layout.ts"
import { routinesForBot } from "../src/managed-routines.tsx"
import type { AppModel } from "../src/model.ts"
import { routineCreateArgs, routineDestination } from "../src/routine-draft.ts"
import { createStore } from "../src/store.ts"
import { page, routineBot, routineFocus } from "../src/ui.ts"

const bot = { id: "b", label: "Alfred", repo: "/bots/a", connector: "bot" }
const botTarget = { kind: "existing-tab" as const, taskId: bot.id, tabId: "tab-3" }

test("bot management includes paused and directly bound deliveries but excludes check-ins and unrelated namesakes", () => {
  const rows = [
    { id: "bound", target: botTarget },
    { id: "paused", sessionTaskId: bot.id, persistentSession: true, enabled: false },
    { id: "wake", tag: BOT_ROUTINE_TAG, sessionTaskId: bot.id },
    { id: "other", target: { ...botTarget, taskId: "b2" } },
    { id: "fresh" },
  ].map((row) => ({ name: "Daily", repo: bot.repo, ...row }) as Automation)
  expect(routinesForBot(rows, bot.id).map((r) => r.id)).toEqual(["bound", "paused"])
  expect(routinesForBot(rows, "absent")).toEqual([])
})

test("a global visit, another page or an inbox routine clears the bot filter", () => {
  const previous = page.get()
  try {
    openPage("routines")
    for (const action of [() => openPage("routines"), () => page.set(null), () => routineFocus.set("other")]) {
      page.set("routines")
      routineBot.set(bot)
      action()
      expect(routineBot.get()).toBeNull()
    }
  } finally {
    routineFocus.set(null)
    routineBot.set(null)
    page.set(previous)
  }
})

test("a scoped draft targets the selected bot tab while global and event drafts keep their original arguments", () => {
  const model = {
    tasks: createStore({ tasks: [bot] }),
    engineTarget: () => ({ tabId: "tab-3" }),
  } as unknown as AppModel
  const destination = routineDestination(model, bot.id)
  expect(destination).toEqual({ repo: bot.repo, target: botTarget })
  expect(routineDestination(model, "missing")).toBeUndefined()
  expect(routineDestination(model)).toBeUndefined()
  const draft = { name: "Daily", repo: null, prompt: "Summarize", schedule: "0 9 * * *" }
  expect(routineCreateArgs({ ...draft, ...destination })).toEqual({
    ...draft,
    repo: bot.repo,
    targetTask: "b",
    targetTab: "tab-3",
  })
  expect(
    routineCreateArgs({ ...draft, triggerMode: "event", eventKind: "webhook", eventFilter: "issues.opened" }),
  ).toEqual({ name: "Daily", prompt: "Summarize", event: "webhook", eventName: "issues", eventAction: "opened" })
})
