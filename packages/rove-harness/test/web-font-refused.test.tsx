// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient, BridgeRequestError } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
import { AppearanceSection } from "rove-web/src/settings/settings-appearance.tsx"
import { toasts } from "rove-web/src/ui.ts"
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

const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined
afterEach(async () => {
  await act(async () => root?.unmount())
  toasts.set([])
  vi.restoreAllMocks()
})

test("a font the server refuses stays in the field, and the reason names the setting, not its key", async () => {
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation((async (op: string) => {
    if (op === "prefs.set") throw new BridgeRequestError("BAD_ARGS", "uiFont must not contain control characters or ; { }")
    return new Promise(() => {})
  }) as never)
  root = createRoot(container)
  await act(async () => root?.render(<AppearanceSection model={new AppModel(client)} />))
  const field = container.querySelector<HTMLInputElement>('input[aria-label="UI font"]') as HTMLInputElement
  await act(async () => field.focus())
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, "Inter; Arial")
    field.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await act(async () => field.blur())
  expect(field.value).toBe("Inter; Arial")
  expect(toasts.get().map((one) => one.text)).toEqual(["UI font can't contain ; { } or control characters."])
})
