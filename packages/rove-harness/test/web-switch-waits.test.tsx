// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { locale } from "rove-web/src/i18n/index.ts"
import { AppModel } from "rove-web/src/model.ts"
import { McpConnector } from "rove-web/src/settings/settings-mcp-connector.tsx"
import * as ui from "rove-web/src/ui.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

vi.hoisted(() => {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: () => null, setItem() {}, removeItem() {} },
  })
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
})

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const AWAY_MS = 500
const status = (enabled: boolean) => ({ enabled, running: enabled, mode: "full", host: "h", configuredPort: 1 })
let root: ReturnType<typeof createRoot>
let sent: boolean[]
let refuse: boolean

beforeEach(async () => {
  vi.useFakeTimers()
  sent = []
  refuse = false
  locale.set("en")
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation(((op: string, args: { enabled: boolean }) => {
    if (op === "mcp.status") return Promise.resolve(status(false))
    if (op !== "mcp.configure") return new Promise(() => {})
    sent.push(args.enabled)
    return new Promise((resolve, reject) =>
      setTimeout(() => (refuse ? reject(new Error("refused")) : resolve(status(args.enabled))), AWAY_MS),
    )
  }) as never)
  client.conn.set({ state: "open", hello: null, failures: 0 } as never)
  root = createRoot(document.body.appendChild(document.createElement("div")))
  await act(async () => root.render(<McpConnector model={new AppModel(client)} />))
})

afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const knob = () => document.querySelector("[role=switch]") as HTMLButtonElement
const shows = () => knob().getAttribute("aria-checked")
const click = () => act(async () => knob().click())
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

test("a switch moves on the click and stays there when the far machine agrees", async () => {
  await click()
  expect(shows()).toBe("true")
  await wait(AWAY_MS)
  expect(shows()).toBe("true")
})

test("a refused switch slides back and says why", async () => {
  const toast = vi.spyOn(ui, "toast")
  refuse = true
  await click()
  expect(shows()).toBe("true")
  await wait(AWAY_MS)
  expect(shows()).toBe("false")
  expect(toast).toHaveBeenCalledWith("refused", "error")
})

test("clicks made while waiting end where the last one left the switch", async () => {
  await click()
  await click()
  expect(shows()).toBe("false")
  await click()
  expect(shows()).toBe("true")
  await wait(AWAY_MS)
  expect(shows()).toBe("true")
  expect(sent).toEqual([true])

  await click()
  await click()
  await click()
  await wait(AWAY_MS)
  expect(shows()).toBe("false")
  expect(sent).toEqual([true, false])
})

test("a change of mind while waiting is sent after the first answer", async () => {
  await click()
  await click()
  await wait(AWAY_MS)
  expect(shows()).toBe("false")
  await wait(AWAY_MS)
  expect(shows()).toBe("false")
  expect(sent).toEqual([true, false])
})
