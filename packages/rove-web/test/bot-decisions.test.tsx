import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { GateRow, TaskRow } from "rove-bridge/protocol"
import { BotDecisions } from "../src/bot-decisions.tsx"
import type { AppModel } from "../src/model.ts"

const bot = (id: string) => ({ id, label: id, repo: `/bots/${id}`, connector: "bot" }) as TaskRow
const worker = (id: string, parentTaskId?: string, dispatcherTaskId?: string) =>
  ({ id, label: id, parentTaskId, dispatcherTaskId }) as TaskRow
const ask = (taskId: string, id: string): GateRow => ({
  taskId,
  id,
  question: `Question ${id}?`,
  label: "stale title",
  tabId: null,
  options: [{ key: "hold", label: "Hold" }],
  status: "open",
  createdAt: "2026-01-01",
})
const hidden = { ...bot("Hidden"), archived: true }
const render = (tasks: TaskRow[], gates: GateRow[]) =>
  renderToStaticMarkup(
    <BotDecisions model={{} as AppModel} payload={{ tasks, archived: [hidden], gates, attention: [] }} />,
  )

test("Bots keeps each visible bot and worker question until its own answer arrives", () => {
  const tasks = [bot("Atlas"), bot("Nova"), worker("Review", "Nova"), worker("Build", undefined, "Review")]
  const first = ask("Atlas", "g-1")
  const second = ask("Build", "g-2")
  const both = render(tasks, [first, second])
  expect(both).toContain("Atlas")
  expect(both).toContain(first.question)
  expect(both).toContain("Nova")
  expect(both).toContain("Build")
  expect(both).toContain(second.question)
  expect(both).toContain("Hold")
  const remaining = render(tasks, [{ ...first, status: "answered", handoff: "undelivered" }, second])
  expect(remaining).not.toContain(first.question)
  expect(remaining).toContain(second.question)
  expect(render(tasks, [])).toContain("Decisions · 0")
})

test("Bots withholds unrelated, hidden and ambiguously owned questions", () => {
  const tasks = [
    bot("Atlas"),
    bot("Nova"),
    worker("Both", "Atlas", "Nova"),
    worker("Private", "Hidden"),
    worker("Mixed", "Hidden", "Atlas"),
    worker("Other"),
    worker("Cycle", "Cycle"),
  ]
  const ids = ["Hidden", "Both", "Private", "Mixed", "Other", "Cycle", "Unknown"]
  const html = render(
    tasks,
    ids.map((id, index) => ask(id, `g-${index}`)),
  )
  expect(html).not.toContain("Question")
  expect(html).toContain("Decisions · 0")
})

test("Bots offers one filter per owner only when multiple bots have open decisions", () => {
  const tasks = [bot("Atlas"), bot("Nova"), worker("Review", "Nova")]
  const work = [ask("Nova", "g-1"), ask("Review", "g-2")]
  expect(render(tasks, work)).not.toContain(">All<")
  const html = render(tasks, [...work, ask("Atlas", "g-3"), ask("Hidden", "g-4")])
  expect(html).toContain(">All<")
  const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ")
  expect(text).toContain("Nova 2")
  expect(text).toContain("Atlas 1")
  expect(html).not.toContain("Hidden")
})

test("two questions for one bot have distinct disclosure names", () => {
  const html = render([bot("Atlas")], [ask("Atlas", "g-1"), ask("Atlas", "g-2")])
  expect(html).toContain('aria-label="Collapse Atlas · Question g-1?"')
  expect(html).toContain('aria-label="Collapse Atlas · Question g-2?"')
})
