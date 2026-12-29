// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { locale } from "rove-web/src/i18n/index.ts"
import { AppModel } from "rove-web/src/model.ts"
import { LaunchView } from "rove-web/src/new-session/launches.tsx"
import { launchFocus, toasts } from "rove-web/src/ui.ts"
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
  Element.prototype.scrollIntoView = () => {}
})

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const launch = {
  id: "L1",
  title: "Fix the flaky test",
  repo: "/work/payments-api",
  prompt: "Fix it",
  launch: true,
  running: false,
  error: "boom",
}

let root: ReturnType<typeof createRoot> | undefined
let container: HTMLDivElement

beforeEach(() => {
  locale.set("en")
  toasts.set([])
  launchFocus.set(null)
  container = document.body.appendChild(document.createElement("div"))
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  container.remove()
  toasts.set([])
  launchFocus.set(null)
  vi.restoreAllMocks()
})

const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve()
}

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void }

function makeClient() {
  const retries: Pending[] = []
  const cancels: Pending[] = []
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation(((op: string) => {
    if (op === "pendingStart.list") return Promise.resolve({ starts: [launch], started: {} })
    if (op === "pendingStart.retry")
      return new Promise((resolve, reject) => {
        retries.push({ resolve, reject })
      })
    if (op === "pendingStart.cancel")
      return new Promise((resolve, reject) => {
        cancels.push({ resolve, reject })
      })
    return Promise.resolve({})
  }) as never)
  client.conn.set({ state: "open", hello: null, failures: 0 } as never)
  return { client, retries, cancels }
}

const button = (label: string) =>
  [...container.querySelectorAll("button")].find((one) => one.textContent?.includes(label)) as HTMLButtonElement | undefined

test("Retry shows its wait on the button and ignores a second press", async () => {
  const { client, retries } = makeClient()
  const model = new AppModel(client)
  root = createRoot(container)
  await act(async () => root?.render(<LaunchView model={model} id="L1" />))
  await act(async () => flush())
  const retry = button("Retry")
  expect(retry).toBeDefined()

  await act(async () => {
    retry?.click()
    await Promise.resolve()
  })
  expect(retries.length).toBe(1)
  expect(retry?.getAttribute("aria-busy")).toBe("true")
  await act(async () => {
    retry?.click()
    await Promise.resolve()
  })
  expect(retries.length).toBe(1)

  await act(async () => {
    retries[0]?.reject(new Error("still broken"))
    await flush()
  })
  await act(async () => flush())
  expect(retry?.getAttribute("aria-busy")).toBeNull()
  expect(toasts.get().map((one) => one.text).join()).toContain("still broken")
})

test("Remove hides the launch at once and brings it back when the server refuses", async () => {
  const { client, cancels } = makeClient()
  const model = new AppModel(client)
  root = createRoot(container)
  await act(async () => root?.render(<LaunchView model={model} id="L1" />))
  await act(async () => flush())
  expect(container.textContent).toContain("Fix the flaky test")

  await act(async () => {
    button("Remove")?.click()
    await Promise.resolve()
  })
  expect(cancels.length).toBe(1)
  expect(container.textContent).not.toContain("Fix the flaky test")

  await act(async () => {
    cancels[0]?.reject(new Error("no"))
    await flush()
  })
  await act(async () => flush())
  expect(container.textContent).toContain("Fix the flaky test")
  expect(toasts.get().map((one) => one.text).join()).toContain("no")
})
