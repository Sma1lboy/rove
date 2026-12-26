import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { GateRow, TaskRow, TasksPayload } from "rove-bridge/protocol"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"
import { MarkdownView, MentionsContext } from "../src/transcript/markdown-view.tsx"
import { renderMention } from "../src/transcript/mentions.tsx"

const ID = "01M9935G6PWNHRHG6EZ9WB3AZW"
const GONE = "01M9935G6PWNHRHG6EZ9WB3AZX"
const task = {
  id: ID,
  title: "Audit: UI pop-in / loading states",
  label: "Audit pop-in",
  repo: "/r/rove",
  workspace: "/r/rove-wt",
  pr: {
    number: 3360,
    url: "https://github.com/o/r/pull/3360",
    title: "session badge",
    lifecycle: "merged",
    checkState: "passing",
  },
} as unknown as TaskRow
const bot = {
  id: "B1",
  title: "Nova",
  label: "Nova",
  repo: "/h/.rove/bots/nova",
  connector: "bot",
} as unknown as TaskRow
const gate = {
  id: "g-1",
  taskId: ID,
  tabId: null,
  question: "Ship it?",
  options: [],
  status: "open",
} as unknown as GateRow
const rows = { tasks: [task, bot], gates: [gate], attention: [] } as unknown as TasksPayload

const model = { tasks: createStore(rows), remote: createStore([]) } as unknown as AppModel

const render = (source: string) =>
  renderToStaticMarkup(
    <MentionsContext.Provider value={(href) => renderMention(href, { rows, model, taskId: ID })}>
      <MarkdownView source={source} />
    </MentionsContext.Provider>,
  )

test("a session link to a known session is a badge with its live label; an unknown one is just the written title", () => {
  const html = render(`Started [pop-in audit](rove://session/${ID}) and [old one](rove://session/${GONE}).`)
  expect(html).toContain(`data-session="${ID}"`)
  expect(html).toContain("Audit pop-in")
  expect(html).toContain(`title="${task.title}"`)
  expect(html).toContain("old one")
  expect(html).not.toContain(GONE)
  expect(html).not.toContain("rove://")
})

test("each kind resolves from what the page already holds; an unknown kind or id reads as its title", () => {
  const html = render(
    "[nova](rove://bot/nova) [#3360](https://github.com/o/r/pull/3360) [#9](https://github.com/o/r/pull/9) [a.ts](rove://file/r/rove-wt/src/a.ts) [ask](rove://gate/g-1) [x](rove://gate/nope) [y](rove://wat/1)",
  )
  expect(html).toContain(`data-session="B1"`)
  expect(html).toContain(`data-mention="pr"`)
  expect(html).toContain("#3360 session badge")
  expect(html).toContain(`href="https://github.com/o/r/pull/9"`)
  expect(html).toContain(`data-mention="file"`)
  expect(html).toContain(`title="/r/rove-wt/src/a.ts"`)
  expect(html).toContain("Ship it?")
  expect(html).not.toContain("rove://")
  expect(html).toContain("</button> x y</p>")
})

test("a link to a file on this computer shows its name and opens that file, whether or not a session holds it", () => {
  const html = render(
    "[本地完整报告](/Users/me/Documents/Codex/report.md) [a.ts](/r/rove-wt/src/a.ts:12) [n](</r/rove-wt/my notes.md>) [gone](/r/rove-wt/no/such.md)",
  )
  expect(html).not.toContain("](")
  expect(html).not.toContain("<a")
  expect(html.match(/data-mention="file"/g)?.length).toBe(4)
  expect(html).toContain(">report.md</span>")
  expect(html).toContain(`title="/Users/me/Documents/Codex/report.md"`)
  expect(html).toContain(`title="/r/rove-wt/src/a.ts"`)
  expect(html).toContain(`title="/r/rove-wt/my notes.md"`)
  expect(html).toContain(`title="/r/rove-wt/no/such.md"`)
})

test("outside a chat with sessions, a link to a file on this computer is just its words, never a link", () => {
  const html = renderToStaticMarkup(<MarkdownView source="see [本地完整报告](/Users/me/Documents/report.md)" />)
  expect(html).toContain("see 本地完整报告")
  expect(html).not.toContain("<a")
  expect(html).not.toContain("/Users/me")
})

test("outside a chat with sessions, a session link degrades to its title, never a dead link", () => {
  const html = renderToStaticMarkup(<MarkdownView source={`see [pop-in audit](rove://session/${ID})`} />)
  expect(html).toContain("pop-in audit")
  expect(html).not.toContain("<a")
})
