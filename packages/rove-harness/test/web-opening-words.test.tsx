// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BlockWorkspace } from "rove-web/src/blocks/block-view.tsx"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
import { useLeaveOnOpen } from "rove-web/src/new-session/new-session-attempt.ts"
import { openedWith, sessionStarting } from "rove-web/src/new-session/opening-session.ts"
import { panels } from "rove-web/src/shell/lazy-views.tsx"
import { followSelection } from "rove-web/src/shell/selection/follow-selection.ts"
import { flies } from "rove-web/src/transcript/outbox-store.ts"
import { newSession } from "rove-web/src/ui.ts"
import { afterEach, beforeAll, expect, test, vi } from "vitest"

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
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready: Promise.resolve(), load: async () => [], check: () => true } })
})
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(globalThis, { CSS: { supports: () => false } })

const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined
beforeAll(() => panels.load(), 120_000)
afterEach(async () => {
  await act(async () => root?.unmount())
  container.replaceChildren()
})

const SENT = "make me a home page"

async function open(id: string, tab?: object) {
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockReturnValue(new Promise(() => {}) as never)
  const model = new AppModel(client)
  const task = { id, label: "Page", branch: "main", repo: "/w/a", kind: "task", engine: { id: "claude", protocol: "claude" } }
  model.tasks.set({ tasks: [task] } as never)
  const tabs = tab ? [{ id: "tab-1", kind: "engine", title: "x", alive: true, engineProtocol: "claude", ...tab }] : []
  model.tabs.set({ [id]: tabs } as never)
  model.selection.set({ taskId: id, tabId: tab ? "tab-1" : null } as never)
  root = createRoot(container)
  await act(async () =>
    root?.render(<BlockWorkspace model={model} task={task as never} active tabs={tabs as never} tabsKnown />),
  )
}
const transcript = () => container.querySelector('[data-tp-part="transcript"]')

test.each([
  ["has no tab yet", undefined],
  ["has a tab whose engine has not started", { engineAlive: false }],
  ["runs and its conversation is still being read", { engineAlive: true }],
])("the sent sentence is there while the new session %s", async (what, tab) => {
  const id = `T-${what}`
  sessionStarting(id)
  openedWith(id, SENT)
  await open(id, tab)
  expect(transcript()?.textContent).toContain(SENT)
  expect(container.querySelector('[data-block-tab^="term:"][aria-selected="true"]')).toBeNull()
})

test("a session whose engine has ended at once shows its terminal, not the sentence", async () => {
  sessionStarting("T-ended")
  openedWith("T-ended", SENT)
  await open("T-ended", { alive: false, engineAlive: false, exit: { code: 1, failure: { cause: "missing" } } })
  expect(container.querySelector('[data-block-tab] [aria-selected="true"]')).not.toBeNull()
  expect(transcript()).toBeNull()
})

test("the page of a new session stays until that session is in the list, so the one before does not show in between", async () => {
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockResolvedValue({ tabs: [] } as never)
  const model = new AppModel(client)
  const before = { id: "before", kind: "task", repo: "/w/a", branch: "main" }
  model.tasks.set({ tasks: [before] } as never)
  model.select("before")
  const off = followSelection(model)
  const seed = { repo: "/w/a", prompt: SENT }
  newSession.set(seed)
  let leave: ReturnType<typeof useLeaveOnOpen> | undefined
  const Page = () => {
    leave = useLeaveOnOpen(model, seed, () => {})
    return null
  }
  root = createRoot(container)
  await act(async () => root?.render(<Page />))
  leave?.open("fresh", SENT)
  expect(newSession.get()).toBe(seed)
  model.tasks.set({ tasks: [before, { ...before, id: "fresh" }] } as never)
  model.selectWhenListed("fresh")
  expect(newSession.get()).toBeNull()
  off()
})

test("the saved copy of the sentence does not fly in again", async () => {
  sessionStarting("T-fly")
  openedWith("T-fly", SENT)
  await open("T-fly")
  expect(flies({ index: 1, role: "user", at: new Date().toISOString(), text: SENT, tools: [] })).toBe(false)
})
