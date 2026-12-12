import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow, TasksPayload } from "rove-bridge/protocol"
import { BotWork } from "../src/bot-work.tsx"
import type { AppModel } from "../src/model.ts"

const bot = (id: string) => ({ id, label: id, connector: "bot", repo: `/bots/${id}` }) as TaskRow
const report = (summary: string, at = "2026-12-11T10:00:00Z") => ({ summary, at })
const job = (id: string, fields: Partial<TaskRow> = {}) =>
  ({ id, label: id, parentTaskId: "Nova", status: "in_progress", report: null, ...fields }) as TaskRow
const render = (tasks: TaskRow[], extra: Partial<TasksPayload> = {}) =>
  renderToStaticMarkup(
    <BotWork
      model={{} as AppModel}
      payload={{
        tasks: [bot("Nova"), bot("Atlas"), ...tasks],
        archived: [{ ...bot("Private"), archived: true }],
        attention: [],
        gates: [],
        ...extra,
      }}
    />,
  )

test("delegated work puts actionable failures ahead of recent reports, including done workers", () => {
  const html = render([
    job("Old", { report: report("Earlier result") }),
    job("Checkout", {
      parentTaskId: undefined,
      dispatcherTaskId: "Build",
      status: "done",
      report: report("212 tests passed", "2026-12-12T09:00:00Z"),
    }),
    job("Build", { parentTaskId: "Atlas" }),
    job("Refund", { rowStatus: { kind: "attention", reason: "dead", since: 1 } }),
  ])
  expect(html).toContain("Nova")
  expect(html).toContain("Atlas")
  expect(html).toContain("engine exited")
  expect(html).toContain("212 tests passed")
  expect(html).toContain("Earlier result")
  expect(html.indexOf("Refund")).toBeLessThan(html.indexOf("Checkout"))
  expect(html.indexOf("Checkout")).toBeLessThan(html.indexOf("Old"))
})

test("delegated work surfaces missing reports and input that is not already a decision", () => {
  const html = render(
    [
      job("Missing", { report: report("outdated report") }),
      job("Consent", { rowStatus: { kind: "needs-input", since: 4 } }),
      job("Gated", { rowStatus: { kind: "needs-input", since: 2 } }),
    ],
    {
      attention: [{ taskId: "Missing", tabId: "tab-2", at: 1, state: "report_missing", unread: true }],
      gates: [
        {
          id: "g-1",
          taskId: "Gated",
          question: "Allow?",
          status: "open",
          tabId: "tab-1",
          options: [],
          createdAt: "",
          label: "",
        },
      ],
    },
  )
  expect(html).toContain("report missing")
  expect(html).not.toContain("outdated report")
  expect(html).toContain("needs input")
  expect(html).not.toContain("Gated")
})

test("hidden or ambiguous ancestry, active work and discarded tasks never expose a report", () => {
  const secret = report("private")
  expect(
    render([
      job("Private child", { parentTaskId: "Private", report: secret }),
      job("Conflict", { dispatcherTaskId: "Atlas", report: secret }),
      job("Mixed", { dispatcherTaskId: "Private", report: secret }),
      job("Orphan", { parentTaskId: "Unknown", report: secret }),
      job("Self", { parentTaskId: "Self", report: secret }),
      job("Running", { rowStatus: { kind: "running", since: 2 }, report: secret }),
      job("Removed", { deleting: true, report: secret }),
      job("Hidden", { archived: true, report: secret }),
      job("Stopped", { status: "canceled", report: secret }),
      job("Unstarted", { noWorktree: true, report: secret }),
    ]),
  ).toBe("")
})

test("a gate in a different tab does not hide a worker waiting for input", () => {
  const row = job("Review", {
    rowStatus: { kind: "needs-input", since: 4 },
    tabStatus: { "tab-2": { kind: "needs-input", since: 4, alive: true, restored: false, tracked: true } },
  })
  const gate = {
    id: "g-4",
    taskId: "Review",
    question: "Allow?",
    status: "open" as const,
    tabId: "tab-1",
    options: [],
    createdAt: "",
    label: "",
  }
  expect(render([row], { gates: [gate] })).toContain("needs input")
  expect(render([row], { gates: [{ ...gate, tabId: "tab-2" }] })).toBe("")
})
