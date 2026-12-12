import { expect, test } from "bun:test"
import type { Automation, AutomationRun } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow } from "rove-bridge/protocol"
import { BotPanel } from "../src/bot-panel.tsx"
import { BOT_ROUTINE_TAG } from "../src/bots.ts"
import { locale } from "../src/i18n/index.ts"
import type { AppModel } from "../src/model.ts"
import { RoutineRecovery } from "../src/routine-alert.tsx"
import { createStore } from "../src/store.ts"

test("only actionable failures in the public routine list get a detail link, even with the same name", () => {
  const storage = globalThis.sessionStorage
  const lang = locale.get()
  try {
    locale.set("en")
    const reply = {
      automations: [
        { id: "hidden", tag: BOT_ROUTINE_TAG, name: "Wake" },
        { id: "failed", name: "Weekly" },
        { id: "healthy", name: "Weekly" },
        { id: "blocked", name: "Blocked" },
      ],
      lastRunStatus: {
        hidden: "dispatch_failed",
        failed: "skipped_unavailable",
        healthy: "dispatched",
        blocked: "skipped_blocked",
      },
    }
    Object.assign(globalThis, {
      sessionStorage: { getItem: (key: string) => (key.includes("bots.routines") ? JSON.stringify(reply) : null) },
    })
    const model = { tasks: createStore(null) } as unknown as AppModel
    const task = { id: "T1", label: "Alfred", repo: "/bot" } as TaskRow
    const html = renderToStaticMarkup(<BotPanel model={model} task={task} />)
    expect(html.match(/View details/g)).toHaveLength(1)
    expect(html.split("</button>").find((part) => part.includes("View details"))).toContain("Weekly")
    expect(html).toContain("Checks in on you")
  } finally {
    Object.assign(globalThis, { sessionStorage: storage })
    locale.set(lang)
  }
})

test("a bound tab gets its own recovery instructions, never a backup suggestion or a stale failure", () => {
  const lang = locale.get()
  const routine = {
    id: "a",
    target: { kind: "existing-tab", taskId: "bot", tabId: "tab-3" },
    precheck: { command: "check", timeoutSeconds: 60 },
  } as Automation
  const last = { automationId: "a", status: "dispatch_failed", error: "Tab stopped" } as AutomationRun
  const show = (run: AutomationRun) =>
    renderToStaticMarkup(<RoutineRecovery routine={routine} last={run} targetTitle="Alfred" />)
  try {
    locale.set("en")
    expect(show(last)).toContain("tab-3 is running in Alfred")
    expect(show(last)).toContain("Run now skips the precheck")
    expect(show(last)).not.toContain("backup")
    locale.set("zh")
    expect(show(last)).toContain("立即运行会跳过预检查")
    expect(show({ ...last, automationId: "b" })).toBe("")
    expect(show({ ...last, status: "dispatched" })).toBe("")
  } finally {
    locale.set(lang)
  }
})
