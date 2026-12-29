// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { locale } from "rove-web/src/i18n/index.ts"
import { AppModel } from "rove-web/src/model.ts"
import { ModeChip } from "rove-web/src/transcript/chat-tools.tsx"
import { screenFacts } from "rove-web/src/transcript/screen-chat.ts"
import { afterEach, expect, test, vi } from "vitest"

vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
})
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let root: ReturnType<typeof createRoot> | undefined

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  document.body.replaceChildren()
  screenFacts.set({})
  vi.restoreAllMocks()
})

test("pressing the mode chip twice while the terminal is busy sends one shift-tab", async () => {
  locale.set("en")
  const client = new BridgeClient("ws://test", "test")
  let calls = 0
  vi.spyOn(client, "request").mockImplementation((() => {
    calls++
    return new Promise(() => {})
  }) as never)
  const model = new AppModel(client)
  screenFacts.set({ "T1/tab-1": { mode: "auto" } as never })
  const task = { id: "T1", label: "T1", engine: { id: "claude", name: "Claude" } } as never
  root = createRoot(document.body.appendChild(document.createElement("div")))
  await act(async () => root?.render(<ModeChip model={model} task={task} tabId="tab-1" />))
  const chip = document.querySelector<HTMLButtonElement>('[data-tp-part="composer-mode-auto"]')!
  expect(chip).not.toBeNull()
  await act(async () => chip.click())
  await act(async () => chip.click())
  expect(calls).toBe(1)
})
