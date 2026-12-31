// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { showEngineTerminal } from "rove-web/src/blocks/block-terminal.ts"
import { BlockWorkspace } from "rove-web/src/blocks/block-view.tsx"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
import { afterEach, expect, test, vi } from "vitest"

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
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) as never
  Element.prototype.scrollIntoView = () => {}
  for (const side of ["clientWidth", "clientHeight"])
    Object.defineProperty(HTMLElement.prototype, side, { configurable: true, get: () => 900 })
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready: Promise.resolve() } })
})
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(globalThis, { CSS: { supports: () => false } })
vi.mock("rove-web/src/blocks/block-items.tsx", async (original) => ({
  ...(await original<object>()),
  BlockBody: () => null,
}))

const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined
afterEach(async () => {
  await act(async () => root?.unmount())
  container.replaceChildren()
})

async function open(id: string, protocol: string, tab: object = {}) {
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockResolvedValue({} as never)
  const model = new AppModel(client)
  const task = { id, label: "Fix login", branch: "main", repo: "/w/a", kind: "task", engine: { id: protocol, protocol } }
  model.tasks.set({ tasks: [task] } as never)
  const tabs = [{ id: "tab-1", kind: "engine", title: "x", alive: true, engineAlive: true, engineProtocol: protocol, ...tab }]
  model.tabs.set({ [id]: tabs } as never)
  model.selection.set({ taskId: id, tabId: "tab-1" })
  root = createRoot(container)
  const props = { model, task: task as never, active: true }
  await act(async () => root?.render(<BlockWorkspace {...props} tabs={[]} tabsKnown={false} />))
  const early = shown()
  await act(async () => root?.render(<BlockWorkspace {...props} tabs={tabs as never} tabsKnown />))
  return early
}
const shown = () =>
  [...container.querySelectorAll('[data-block-tab] [aria-selected="true"]')].map((tab) =>
    tab.closest("[data-block-tab]")?.getAttribute("data-block-tab"),
  )

test.each(["running", "waiting", "finished"])(
  "a %s session this browser never opened shows its chat, never the terminal first",
  async (state) => {
    expect(await open(`T-${state}`, "claude", { state })).toEqual(["none"])
    expect(shown()).toEqual(["chat:tab-1"])
    expect(container.querySelector('[data-block-tab="term:tab-1"]')).toBeNull()
  },
)

test("a session whose engine has no chat, and one asked for in its terminal, open on the terminal", async () => {
  await open("T-other", "kimi")
  expect(shown()).toEqual(["term:tab-1"])
  await act(async () => root?.unmount())
  showEngineTerminal("T-pane", "tab-1")
  await open("T-pane", "claude")
  expect(shown()).toEqual(["term:tab-1"])
})
