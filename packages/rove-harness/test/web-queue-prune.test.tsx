// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { QueueList } from "rove-web/src/transcript/queue/queue-list.tsx"
import { sendingNow } from "rove-web/src/transcript/queue/hidden.ts"
import type { AppModel } from "rove-web/src/model.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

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
let container: HTMLDivElement

beforeEach(() => {
  container = document.body.appendChild(document.createElement("div"))
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  document.body.replaceChildren()
  sendingNow.set(new Set())
  vi.restoreAllMocks()
})

test("QueueList prunes sending marks only for rows it has shown", async () => {
  sendingNow.set(new Set(["q-1", "f-other", "q-other"]))
  root = createRoot(container)
  const render = (ids: readonly string[]) =>
    act(async () =>
      root?.render(
        <QueueList
          model={{ client: {} } as AppModel}
          taskId="T1"
          items={ids.map((id) => ({ id, tabId: "tab-1", text: id, waits: "quiet" }))}
          unread={false}
          onEdit={() => {}}
          onRemove={() => {}}
          onNow={() => {}}
        />,
      ),
    )
  await render(["q-1"])
  expect(sendingNow.get().has("q-1")).toBe(true)
  await render([])
  expect(sendingNow.get().has("q-1")).toBe(false)
  expect(sendingNow.get().has("f-other")).toBe(true)
  expect(sendingNow.get().has("q-other")).toBe(true)
})
