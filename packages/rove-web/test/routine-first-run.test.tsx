import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"

const g = globalThis as Record<string, unknown>
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: { language: "en-US", languages: ["en-US"], platform: "Linux", userAgent: "bun" },
})
g.window ??= globalThis
const memory = new Map<string, string>()
g.localStorage ??= {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
}
g.sessionStorage ??= g.localStorage
g.location ??= { hash: "", search: "", pathname: "/", origin: "http://localhost", href: "http://localhost/" }
const { Card } = await import("../src/kanban/kanban-parts.tsx")
const { RunResponse } = await import("../src/routines/run-response.tsx")
const { markdownReady } = await import("../src/transcript/markdown/markdown-body.tsx")

const said = (status: "dispatched" | "script_failed", text: string) =>
  renderToStaticMarkup(
    <RunResponse run={{ status, response: { text, at: "2026-12-28T17:00:00.000Z" } }} className="x" />,
  )

test("what an agent reports back is drawn as Markdown, and a script's output and JSON stay as written", async () => {
  await markdownReady
  const reply = said("dispatched", "**express 4 → 5** is the risky one: `res.sendFile`")
  expect(reply).toContain("<strong")
  expect(reply).not.toContain("**")
  expect(reply).not.toContain("`")
  const output = said("script_failed", "src/**/*.ts: 2 unused `import`s\nexit 1")
  expect(output).toContain("src/**/*.ts: 2 unused `import`s\nexit 1")
  expect(output).toContain("whitespace-pre-wrap")
  expect(said("dispatched", '{"behind":3}')).toContain("{\n  &quot;behind&quot;: 3\n}")
})

test("one click on a Kanban card opens it, selected or not", () => {
  const opened: boolean[] = []
  for (const selected of [false, true]) {
    const card = Card({
      issue: { id: 1, title: "Retry failed webhooks", body: "", status: "open", created: "2026-12-28" },
      column: "backlog",
      selected,
      badge: null,
      onOpen: () => opened.push(selected),
      onMenu: () => {},
    })
    card.props.onClick()
  }
  expect(opened).toEqual([false, true])
})
