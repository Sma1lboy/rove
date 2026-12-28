// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
import { SplitPane } from "rove-web/src/split/split-view.tsx"
import { useStore } from "rove-web/src/store.ts"
import { afterEach, expect, test, vi } from "vitest"

vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
  Object.assign(document, { fonts: { check: () => true, load: async () => [] } })
})
vi.mock("rove-web/src/terminal/term-pool.ts", async (original) => ({
  ...(await original<object>()),
  leaseTerminal: async () => ({
    release: () => {},
    handle: {
      stream: "T1::tab-1",
      reattach: async () => {},
      setEngine() {},
      armCtrl() {},
      term: { hasSelection: () => false, onSelectionChange: () => ({ dispose() {} }), focus() {}, blur() {} },
    },
  }),
}))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const container = document.createElement("div")
document.body.append(container)
const root = createRoot(container)
afterEach(async () => {
  await act(async () => root.unmount())
  vi.restoreAllMocks()
})

test("the stopped card stays gone after Resume, though the tab list was read before the engine came back", async () => {
  const exit = { code: 143, signal: null, failure: { cause: "stopped", engine: "Claude" } }
  const tab = { id: "tab-1", kind: "engine", alive: true, engineAlive: false, exit }
  const status = (reason: string, since: number) =>
    ({
      tasks: [{ id: "T1", label: "Fix", tabStatus: { "tab-1": { kind: "idle", reason, since } } }],
      gates: [],
      attention: [],
    }) as never
  let resumed = false
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation((async (op: string) => {
    if (op === "term.revive") resumed = true
    if (op === "task.tabs") return { tabs: [resumed ? { ...tab, engineAlive: true, exit: null } : tab] }
    return op === "term.revive" ? {} : new Promise(() => {})
  }) as never)
  const model = new AppModel(client)
  model.tasks.set(status("dead", 5))
  model.tabs.set({ T1: [tab] } as never)
  const Pane = () => {
    const [row] = useStore(model.tabs).T1 ?? []
    return row ? <SplitPane model={model} taskId="T1" tab={row} /> : null
  }
  const card = () => container.querySelector("[data-engine-failure]:not([aria-hidden] *)")
  await act(async () => root.render(<Pane />))
  await vi.waitFor(() => expect(card()?.textContent).toContain("Resume conversation"))
  await act(async () => [...container.querySelectorAll("button")].find((b) => b.textContent === "Resume conversation")?.click())
  expect(resumed).toBe(true)
  expect(card()).toBeNull()

  await act(async () => model.tasks.set(status("idle", 9)))
  expect(card()).toBeNull()
})
