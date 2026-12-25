// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { locale } from "rove-web/src/i18n/index.ts"
import { AppModel } from "rove-web/src/model.ts"
import { ModsManager } from "rove-web/src/mods/mods-manager.tsx"
import { afterEach, expect, test, vi } from "vitest"

const screen = vi.hoisted(() => {
  const screen = { phone: false }
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: () => null, setItem() {}, removeItem() {} },
  })
  window.matchMedia = ((query: string) => ({
    matches: screen.phone && query.includes("max-width"),
    addEventListener() {},
    removeEventListener() {},
  })) as never
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
  return screen
})

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot>
afterEach(async () => {
  await act(async () => root.unmount())
  vi.restoreAllMocks()
})

test.each([["phone", true], ["desktop", false]])("%s: Installed picked before the mod list arrives stays open when the list turns out empty", async (_, phone) => {
  screen.phone = phone
  root = createRoot(container)
  locale.set("en")
  let arrive = (_: unknown) => {}
  const list = new Promise((resolve) => {
    arrive = resolve
  })
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation(((op: string) =>
    op === "plugins.list" ? list : new Promise(() => {})) as never)
  client.conn.set({ state: "open", hello: null, failures: 0 } as never)
  await act(async () => root.render(<ModsManager model={new AppModel(client)} />))
  const installed = [...document.querySelectorAll<HTMLElement>("[role=tab]")].find((tab) => tab.textContent === "Installed")
  await act(async () => installed?.click())
  await act(async () => arrive({ plugins: [] }))
  expect(document.body.textContent).toContain("No mods downloaded yet.")
  expect(document.querySelector("[role=tab][aria-selected=true]")?.textContent).toBe("Installed")
})
