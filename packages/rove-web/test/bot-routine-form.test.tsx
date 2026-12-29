import { afterAll, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { AppModel } from "../src/model.ts"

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
const { locale } = await import("../src/i18n/index.ts")
const { RoutineComposer } = await import("../src/routines/routine-composer.tsx")
const { createStore } = await import("../src/store.ts")

const was = locale.get()
afterAll(() => locale.set(was))

const conn = createStore({ state: "open", hello: null, failures: 0 })
const model = { client: { request: async () => ({}), conn } } as unknown as AppModel
const form = (bot?: string) =>
  renderToStaticMarkup(
    <RoutineComposer
      model={model}
      repos={["/bots/atlas"]}
      tasks={[{ id: "atlas", title: "Atlas", repo: "/bots/atlas" }]}
      defaultRepo="/bots/atlas"
      defaultTarget={{ kind: "existing-tab", taskId: "atlas", tabId: "tab-1" }}
      bot={bot}
      onSubmit={() => {}}
    />,
  )

test("a routine started from a bot asks its name, what to do and when, and nothing about where it goes", () => {
  locale.set("en")
  const own = form("Atlas")
  expect(own).toContain("New routine for Atlas")
  expect(own).toContain("What it should do")
  for (const gone of ["Workspace", "Deliver to", "Existing engine tab", "tab-1", "Trigger"])
    expect(own).not.toContain(gone)
  const full = form()
  for (const kept of ["Workspace", "Deliver to", "Existing engine tab", "tab-1", "Trigger"])
    expect(full).toContain(kept)
})
