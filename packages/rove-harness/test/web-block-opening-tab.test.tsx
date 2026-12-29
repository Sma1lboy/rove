// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, test, vi } from "vitest"
import { BlockHead } from "rove-web/src/blocks/block-head.tsx"
import type { Leaf } from "rove-web/src/blocks/block-model.ts"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
import { addOpeningTab, openingTabs } from "rove-web/src/sessions/tabs/opening-tabs.ts"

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
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready: Promise.resolve() } })
})
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  openingTabs.set({})
  container.replaceChildren()
})

const leaf = (id: string): Leaf => ({ kind: "leaf", id, tabs: [], active: null })

test("an opening tab is drawn once, in the block whose + was pressed", async () => {
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockResolvedValue({} as never)
  const model = new AppModel(client)
  model.tasks.set({
    tasks: [{ id: "T1", label: "Fix login", branch: "main", repo: "/w/a", kind: "task" }],
  } as never)
  addOpeningTab("T1", "shell", "b2")
  root = createRoot(container)
  const props = {
    model,
    task: model.tasks.get()?.tasks[0] as never,
    tabs: [],
    items: new Map(),
    style: {},
    lifted: null,
    focused: false,
    several: true,
    zoomed: null,
    corner: null,
    home: null,
    drawn: new Set(["b1", "b2"]),
    width: 600,
    lead: false,
    trail: false,
    onPick: () => {},
    onFocus: () => {},
  }
  await act(async () =>
    root?.render(
      <>
        <BlockHead {...props} leaf={leaf("b1")} />
        <BlockHead {...props} leaf={leaf("b2")} />
      </>,
    ),
  )
  expect(container.querySelectorAll('[aria-busy="true"]')).toHaveLength(1)
  expect(container.querySelector('[data-block-head="b2"] [aria-busy="true"]')).not.toBeNull()
  expect(container.querySelector('[data-block-head="b1"] [aria-busy="true"]')).toBeNull()
})
