// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, test, vi } from "vitest"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { KanbanView } from "rove-web/src/kanban/kanban-view.tsx"
import { AppModel } from "rove-web/src/model.ts"

vi.hoisted(() => {
  for (const name of ["localStorage", "sessionStorage"]) {
    const values = new Map<string, string>()
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
        clear: () => values.clear(),
      },
    })
  }
  window.matchMedia = (query) => ({ matches: query.includes("reduced-motion"), addEventListener() {}, removeEventListener() {} }) as never
  Element.prototype.scrollIntoView = () => {}
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  class FiresOnce extends NoopObserver {
    constructor(private readonly run: () => void) {
      super()
    }
    observe() {
      this.run()
    }
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: FiresOnce })
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready: Promise.resolve() } })
})

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  localStorage.clear()
  sessionStorage.clear()
  vi.restoreAllMocks()
})


const issue = (id: number, status: string) => ({ id, title: `issue ${id}`, body: "", status, createdAt: "2026-12-01", updatedAt: "2026-12-01" })

test("on a narrow board every lane can be opened, also an empty one", async () => {
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation((async (op: string) => {
    if (op === "repos.list" || op === "issue.repos") return { repos: ["/w/app"] }
    if (op === "issue.list") return { repoRoot: "/w/app", nextId: 3, issues: [issue(1, "open"), issue(2, "doing")] }
    return {}
  }) as never)
  root = createRoot(container)
  await act(async () => root?.render(<KanbanView model={new AppModel(client)} />))
  await act(async () => {})
  const lane = (name: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith(name))
  const cards = () => [...container.querySelectorAll("[data-issue]")].map((el) => el.getAttribute("data-issue"))
  await act(async () => lane("Backlog")?.click())
  expect(cards()).toEqual(["1"])
  await act(async () => lane("Done")?.click())
  expect(cards()).toEqual([])
  expect(container.textContent).toContain("No cards")
  await act(async () => lane("In progress")?.click())
  expect(cards()).toEqual(["2"])
})
