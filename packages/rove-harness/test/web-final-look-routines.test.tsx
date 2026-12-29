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
const makeRoutine = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  prompt: `Run ${name}`,
  repo: "/work/payments-api",
  schedule: "0 9 * * *",
  enabled: true,
  nextRunAt: start,
  missedRunGraceMinutes: 60,
  persistentSession: false,
  ...extra,
})

let root: ReturnType<typeof createRoot> | undefined
let container: HTMLDivElement

beforeEach(() => {
  locale.set("en")
  toasts.set([])
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: () => null, setItem() {}, removeItem() {}, clear() {} },
  })
  container = document.body.appendChild(document.createElement("div"))
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  document.body.replaceChildren()
  toasts.set([])
  vi.restoreAllMocks()
})

const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

function setup(automations: readonly unknown[], overrides: Record<string, (args?: Record<string, unknown>) => unknown> = {}) {
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation(((op: string, args: Record<string, unknown> = {}) => {
    const custom = overrides[op]
    if (custom) return custom(args)
    if (op === "routine.list") return Promise.resolve({ automations, keepsDaemonAlive: false })
    if (op === "engines.list") return Promise.resolve({ engines: [{ id: "claude", name: "Claude" }, { id: "codex", name: "Codex" }] })
    if (op === "routine.runs") return Promise.resolve({ runs: [] })
    if (op === "routine.preview") return Promise.resolve({ runs: [], timeZone: "UTC" })
    if (op === "pendingStart.list") return Promise.resolve({ starts: [] })
    return Promise.resolve({})
  }) as never)
  client.conn.set({ state: "open", hello: null, failures: 0 } as never)
  const model = new AppModel(client)
  model.tasks.set({ tasks: [], attention: [], gates: [], archived: [] } as never)
  root = createRoot(container)
  return { model, client }
}

const rowSection = (name: string) => {
  const row = [...container.querySelectorAll<HTMLElement>("[data-row]")].find((el) => el.textContent?.includes(name))
  return row?.closest("section")?.querySelector("h2")?.textContent ?? ""
}

test("a mounted switch does not pin an old state after another routine is selected", async () => {
  let list = [makeRoutine("r1", "Morning brief"), makeRoutine("r2", "Evening sweep")]
  const { model } = setup(list, {
    "routine.list": () => Promise.resolve({ automations: list, keepsDaemonAlive: false }),
  })
  await act(async () => root?.render(<RoutinesView model={model} />))
  await act(async () => flush())
  await act(async () => (container.querySelector('[data-row="1"]') as HTMLElement).click())
  await act(async () => flush())
  list = [makeRoutine("r1", "Morning brief", { enabled: false }), list[1]!]
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"))
    await flush()
  })
  expect(rowSection("Morning brief")).toContain("Paused")
})

test("a toggle refusal clears its preview after another routine is selected", async () => {
  const calls: Array<PromiseWithResolvers<unknown>> = []
  const { model } = setup([makeRoutine("r1", "Morning brief"), makeRoutine("r2", "Evening sweep")], {
    "routine.setEnabled": () => {
      const next = Promise.withResolvers<unknown>()
      calls.push(next)
      return next.promise
    },
  })
  await act(async () => root?.render(<RoutinesView model={model} />))
  await act(async () => flush())
  await act(async () => {
    container.querySelector<HTMLButtonElement>("[role=switch]")!.click()
    await flush()
  })
  expect(calls).toHaveLength(1)
  expect(rowSection("Morning brief")).toContain("Paused")
  const second = [...container.querySelectorAll<HTMLElement>("[data-row]")].find((row) =>
    row.textContent?.includes("Evening sweep"),
  )!
  await act(async () => {
    second.click()
    await flush()
  })
  await act(async () => {
    calls[0]!.reject(new Error("nope"))
    await flush()
    await flush()
  })
  expect(rowSection("Morning brief")).toContain("Active")
  expect(toasts.get().map((one) => one.text).join()).toContain("nope")
})

test("two quick pause presses move the routine on both presses and a refusal puts it back", async () => {
  const calls: Array<PromiseWithResolvers<unknown>> = []
  const { model } = setup([makeRoutine("r1", "Morning brief"), makeRoutine("r2", "Evening sweep")], {
    "routine.setEnabled": () => {
      const next = Promise.withResolvers<unknown>()
      calls.push(next)
      return next.promise
    },
  })
  await act(async () => root?.render(<RoutinesView model={model} />))
  await act(async () => flush())
  const knob = () => container.querySelector("[role=switch]") as HTMLButtonElement
  expect(rowSection("Morning brief")).toContain("Active")
  await act(async () => {
    knob().click()
    await flush()
  })
  expect(calls).toHaveLength(1)
  expect(knob().getAttribute("aria-checked")).toBe("false")
  expect(rowSection("Morning brief")).toContain("Paused")
  await act(async () => {
    knob().click()
    await flush()
  })
  expect(calls).toHaveLength(1)
  expect(knob().getAttribute("aria-checked")).toBe("true")
  expect(rowSection("Morning brief")).toContain("Active")
  await act(async () => {
    calls[0]?.reject(new Error("nope"))
    await flush()
    await flush()
  })
  expect(knob().getAttribute("aria-checked")).toBe("true")
  expect(rowSection("Morning brief")).toContain("Active")
  expect(toasts.get().map((one) => one.text).join()).toContain("nope")
})

test("Run now shows the running line without adding dots to the button", async () => {
  const pending = Promise.withResolvers<unknown>()
  const { model } = setup([makeRoutine("r1", "Morning brief")], {
    "routine.runNow": () => pending.promise,
  })
  await act(async () => root?.render(<RoutinesView model={model} />))
  await act(async () => flush())
  const button = [...container.querySelectorAll<HTMLButtonElement>("button")].find((el) =>
    el.textContent?.includes("Run now"),
  )!
  await act(async () => {
    button.click()
    await flush()
  })
  expect(button.getAttribute("aria-busy")).toBeNull()
  expect(container.textContent).toContain("Running Morning brief")
  await act(async () => {
    pending.resolve({ status: "dispatched" })
    await flush()
    await flush()
  })
})

test("moving an engine row swaps at once without dots and rolls back on failure", async () => {
  const pending: Array<PromiseWithResolvers<unknown>> = []
  const routine = makeRoutine("r1", "Morning brief", {
    vendor: "claude",
    model: "sonnet",
    engineFallback: "codex:gpt-5",
  })
  const { model } = setup([routine], {
    "routine.setEngine": () => {
      const next = Promise.withResolvers<unknown>()
      pending.push(next)
      return next.promise
    },
  })
  await act(async () => root?.render(<RoutinesView model={model} />))
  await act(async () => flush())
  const rows = () =>
    [...container.querySelectorAll<HTMLButtonElement>('button[aria-label="Remove engine"]')].map(
      (button) => button.parentElement?.parentElement?.textContent ?? "",
    )
  expect(rows()).toHaveLength(2)
  expect(rows()[0]).toContain("Claude")
  expect(rows()[1]).toContain("Codex")
  const down = container.querySelector<HTMLButtonElement>('button[aria-label="Move down"]')!
  await act(async () => {
    down.click()
    await flush()
  })
  expect(pending).toHaveLength(1)
  expect(rows()[0]).toContain("Codex")
  expect(rows()[1]).toContain("Claude")
  expect(
    [...container.querySelectorAll<HTMLButtonElement>('button[aria-label="Move up"], button[aria-label="Move down"], button[aria-label="Remove engine"]')].some(
      (button) => button.hasAttribute("aria-busy"),
    ),
  ).toBe(false)
  await act(async () => {
    pending[0]?.reject(new Error("nope"))
    await flush()
    await flush()
  })
  expect(rows()[0]).toContain("Claude")
  expect(rows()[1]).toContain("Codex")
  expect(toasts.get().map((one) => one.text).join()).toContain("nope")
})
