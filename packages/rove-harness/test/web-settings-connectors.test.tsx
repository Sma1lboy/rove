// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { locale } from "rove-web/src/i18n/index.ts"
import { AppModel } from "rove-web/src/model.ts"
import { MachinesConnector } from "rove-web/src/settings/settings-connectors.tsx"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

vi.hoisted(() => {
  const values = new Map<string, string>()
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
      clear: () => values.clear(),
    },
  })
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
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
let root: ReturnType<typeof createRoot> | undefined
const container = document.createElement("div")
document.body.append(container)

beforeEach(() => {
  locale.set("en")
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  container.replaceChildren()
  vi.restoreAllMocks()
})

const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve()
}
const button = (text: string) =>
  [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim().includes(text))

test("one machine actions dots only the pressed button", async () => {
  const sync = Promise.withResolvers<unknown>()
  const login = Promise.withResolvers<unknown>()
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation(((op: string, args: Record<string, unknown> = {}) => {
    if (op === "machines.list") return Promise.resolve({ machines: [{ alias: "m1", hostLabel: "Box", state: "online" }] })
    if (op === "github.status") {
      const account = args.machine === "m1" ? "bob" : "alice"
      return Promise.resolve({
        status: {
          git: "2.4.0",
          gh: "2.6.0",
          account,
          protocol: "https",
          gitUsesGh: true,
          ssh: { ok: true },
          login: null,
        },
      })
    }
    if (op === "github.sync") return sync.promise
    if (op === "github.login") return login.promise
    return Promise.resolve({})
  }) as never)
  client.conn.set({ state: "open", hello: null, failures: 0 } as never)
  const model = new AppModel(client)
  root = createRoot(container)
  await act(async () => root?.render(<MachinesConnector model={model} />))
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await flush()
  })
  const useRove = button("Use Rove's account")
  const loginThere = button("Log in there")
  expect(useRove, container.textContent ?? "").toBeDefined()
  expect(loginThere, container.textContent ?? "").toBeDefined()
  await act(async () => useRove?.click())
  expect(useRove?.getAttribute("aria-busy")).toBe("true")
  expect(loginThere?.getAttribute("aria-busy")).toBeNull()
  await act(async () => loginThere?.click())
  expect(loginThere?.getAttribute("aria-busy")).toBe("true")
  expect(useRove?.getAttribute("aria-busy")).toBeNull()
  await act(async () => {
    sync.resolve({ ok: true, result: {} })
    await flush()
    await flush()
  })
  expect(loginThere?.getAttribute("aria-busy")).toBe("true")
  await act(async () => {
    login.resolve({ ok: false, reason: "failed", message: "nope" })
    await flush()
    await flush()
  })
  expect(loginThere?.getAttribute("aria-busy")).toBeNull()
})
