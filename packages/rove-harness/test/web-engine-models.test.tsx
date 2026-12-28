// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { ModelsFrom } from "rove-web/src/engine-pick/ask-models.ts"
import { EngineMenu } from "rove-web/src/engine-pick/engine-menu.tsx"
import { AppModel } from "rove-web/src/model.ts"
import { useEngineChoice } from "rove-web/src/sessions/task-dialogs.tsx"
import { expect, test, vi } from "vitest"

vi.hoisted(() => {
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) as never
  Element.prototype.scrollIntoView = () => {}
  Object.assign(globalThis, {
    IS_REACT_ACT_ENVIRONMENT: true,
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  })
})

test("opening the model menu asks an engine that listed no models again, and shows what it says now", async () => {
  const client = new BridgeClient("ws://test", "test")
  const asked: unknown[] = []
  vi.spyOn(client, "request").mockImplementation(async (op, args) => {
    asked.push([op, args])
    return { models: [{ id: "acme/one" }] } as never
  })
  const host = document.body.appendChild(document.createElement("div"))
  const root = createRoot(host)
  const set = { engine: "opencode", model: "", effort: "" }
  await act(async () =>
    root.render(
      <ModelsFrom.Provider value={new AppModel(client)}>
        <EngineMenu
          engines={[{ id: "opencode", name: "OpenCode", acceptsModel: true, models: null }]}
          sets={{ set, of: () => set, change: () => {}, keep: () => {} }}
          onEngine={() => {}}
          onDone={() => {}}
        />
      </ModelsFrom.Provider>,
    ),
  )
  expect(asked).toEqual([])
  await act(async () => host.querySelector<HTMLElement>('[data-field="model"]')?.click())
  expect(asked).toEqual([["engine.models", { engine: "opencode" }]])
  expect([...host.querySelectorAll('[role="option"]')].map((row) => row.textContent)).toContain("acme/one")
  await act(async () => root.unmount())
})

test("engines can be picked before their models are listed, and the models are read once they are", async () => {
  vi.useFakeTimers()
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "onOpen").mockImplementation((fn) => {
    fn()
    return () => {}
  })
  const row = { id: "opencode", name: "OpenCode", ready: true }
  let asked = 0
  vi.spyOn(client, "request").mockImplementation(
    async (op) =>
      (op !== "engines.list"
        ? {}
        : ++asked < 3
        ? { engines: [{ ...row, models: null }], modelsPending: true }
        : { engines: [{ ...row, models: [{ id: "acme/one" }] }] }) as never,
  )
  const model = new AppModel(client)
  function Choice() {
    const { engine, engines } = useEngineChoice(model)
    return `${engine} ${engines[0]?.models?.[0]?.id ?? "no models"}`
  }
  const host = document.body.appendChild(document.createElement("div"))
  const root = createRoot(host)
  await act(async () => root.render(<Choice />))
  expect(host.textContent).toBe("opencode no models")
  await act(async () => vi.advanceTimersByTimeAsync(4_000))
  expect(host.textContent).toBe("opencode acme/one")
  await act(async () => vi.advanceTimersByTimeAsync(20_000))
  expect(asked).toBe(3)
  await act(async () => root.unmount())
  vi.useRealTimers()
})
