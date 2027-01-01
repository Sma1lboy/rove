// @vitest-environment jsdom
import { installTooltips } from "@sma1lboy/rove-ui/tooltip.ts"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
import { WelcomePane } from "rove-web/src/shell/welcome-view.tsx"
import { menu } from "rove-web/src/ui.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
window.matchMedia ??= ((query: string) => ({ matches: query.includes("reduced-motion"), addEventListener() {}, removeEventListener() {} })) as never
class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })

beforeEach(() => void vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

test("a custom agent whose program is gone says so on the first page and starts no session", async () => {
  const mine = { id: "mine", name: "Mine", custom: true, install: null, binary: "/opt/mine", binaryFound: false }
  const model = new AppModel(new BridgeClient(() => { throw new Error("no server") }))
  model.client.request = ((op: string) =>
    Promise.resolve(
      op === "welcome.env" ? { engines: [], signedOut: [], git: true, start: null } : op === "engines.settings" ? { engines: [mine] } : {},
    )) as never
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => root.render(<WelcomePane model={model} />))
  await act(async () => container.querySelector<HTMLElement>("[data-field=agent-more]")?.click())
  await act(async () => menu.get()?.items.find((item) => item.label === "Mine")?.run?.())
  expect(container.querySelector("[data-chip=mine] [data-have]")).toBeNull()
  expect(container.textContent).toContain("/opt/mine is not on this computer")
  expect(container.querySelector("[data-field=start-first-task]")).toBeNull()
  await act(async () => root.unmount())
})

test("a line the installer prints on the first page repeats in a tooltip only when it is cut off", async () => {
  installTooltips()
  const said = "Downloading Claude Code for darwin-arm64"
  const model = new AppModel(new BridgeClient(() => { throw new Error("no server") }))
  model.client.request = ((op: string, _args: unknown, line?: (text: string) => void) => {
    if (op !== "engine.install") return Promise.resolve(op === "welcome.env" ? { engines: [], signedOut: [], git: true, start: null } : {})
    line?.(said)
    return new Promise(() => {})
  }) as never
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => root.render(<WelcomePane model={model} />))
  await act(async () => container.querySelector<HTMLElement>("[data-field=first-run-install]")?.click())
  const label = container.querySelector("[data-field=first-run-log] span")
  if (!label) throw new Error(container.textContent ?? "")
  const tip = async () => {
    label.dispatchEvent(new MouseEvent("pointerout", { bubbles: true }))
    await act(async () => vi.advanceTimersByTimeAsync(5000))
    label.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }))
    await act(async () => vi.advanceTimersByTimeAsync(5000))
    return [...document.querySelectorAll("[role=tooltip]")].filter((one) => !(one as HTMLElement).hidden).map((one) => one.textContent)
  }
  expect(await tip()).toEqual([])
  Object.defineProperty(label, "scrollWidth", { configurable: true, value: 300 })
  expect(await tip()).toEqual([said])
  await act(async () => root.unmount())
})
