import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow } from "rove-bridge/protocol"
import { MarkdownView, SessionLinksContext } from "../src/markdown-view.tsx"

const ID = "01M9935G6PWNHRHG6EZ9WB3AZW"
const GONE = "01M9935G6PWNHRHG6EZ9WB3AZX"
const task = { id: ID, title: "Audit: UI pop-in / loading states", label: "Audit pop-in" } as TaskRow

const render = (source: string) =>
  renderToStaticMarkup(
    <SessionLinksContext.Provider value={{ find: (id) => (id === ID ? task : undefined), open: () => {} }}>
      <MarkdownView source={source} />
    </SessionLinksContext.Provider>,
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

test("outside a chat with sessions, a session link degrades to its title, never a dead link", () => {
  const html = renderToStaticMarkup(<MarkdownView source={`see [pop-in audit](rove://session/${ID})`} />)
  expect(html).toContain("pop-in audit")
  expect(html).not.toContain("<a")
})
