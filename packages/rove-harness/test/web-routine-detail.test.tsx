// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { locale } from "rove-web/src/i18n/index.ts"
import { AppModel } from "rove-web/src/model.ts"
import { RoutinesView } from "rove-web/src/routines/routines-view.tsx"
import { toasts } from "rove-web/src/ui.ts"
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

const start = new Date(Date.now() + 3_600_000).toISOString()
const makeRoutine = (id: string, name: string) => ({
  id,
  name,
  prompt: `Run ${name}`,
  repo: "/work/payments-api",
  schedule: "0 9 * * *",
  enabled: true,
  nextRunAt: start,
  missedRunGraceMinutes: 60,
  persistentSession: false,
})

let root: ReturnType<typeof createRoot> | undefined
let container: HTMLDivElement

beforeEach(() => {
  locale.set("en")
  toasts.set([])
  container = document.body.appendChild(document.createElement("div"))
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  container.remove()
  toasts.set([])
  vi.restoreAllMocks()
})

const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve()
}

test("toggling the first routine keeps its detail while it moves sections", async () => {
  const automations = [makeRoutine("r1", "Morning brief"), makeRoutine("r2", "Evening sweep")]
  const pending: {
    resolve: (value: unknown) => void
    reject: (error: Error) => void
  }[] = []
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation(((op: string, args: { id?: string; enabled?: boolean }) => {
    if (op === "routine.list") return Promise.resolve({ automations, keepsDaemonAlive: false })
    if (op === "routine.runs" || op === "routine.preview" || op === "engines.list") return Promise.resolve({})
    if (op === "routine.setEnabled") {
      return new Promise((resolve, reject) => {
        pending.push({ resolve, reject })
      })
    }
    return new Promise(() => {})
  }) as never)
  client.conn.set({ state: "open", hello: null, failures: 0 } as never)
  const model = new AppModel(client)
  model.tasks.set({ tasks: [], attention: [], gates: [], archived: [] } as never)

  root = createRoot(container)
  await act(async () => root?.render(<RoutinesView model={model} />))
  await act(async () => flush())

  const title = () =>
    [...container.querySelectorAll("h2")]
      .map((one) => one.textContent)
      .find((text) => text === "Morning brief" || text === "Evening sweep")
  const knob = () => container.querySelector("[role=switch]") as HTMLButtonElement

  expect(title()).toBe("Morning brief")
  expect(knob().getAttribute("aria-checked")).toBe("true")

  await act(async () => {
    knob().click()
    await Promise.resolve()
  })
  await act(async () => flush())

  expect(pending.length).toBe(1)
  expect(knob().getAttribute("aria-checked")).toBe("false")
  expect(title()).toBe("Morning brief")

  await act(async () => {
    pending[0]?.reject(new Error("nope"))
    await flush()
  })
  await act(async () => flush())

  expect(knob().getAttribute("aria-checked")).toBe("true")
  expect(title()).toBe("Morning brief")
  expect(toasts.get().map((one) => one.text).join()).toContain("nope")
})
