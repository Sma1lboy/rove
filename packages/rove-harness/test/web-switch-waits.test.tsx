// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { locale } from "rove-web/src/i18n/index.ts"
import { AppModel } from "rove-web/src/model.ts"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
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
let extra: ReturnType<typeof createRoot> | undefined
let extraHost: HTMLDivElement | undefined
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
  await act(async () => extra?.unmount())
  extra = undefined
  extraHost = undefined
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

const picks = [
  { value: "a", label: "A" },
  { value: "b", label: "B" },
]

async function mountSegmented(value: string, onPick: (next: string) => unknown) {
  extraHost = document.body.appendChild(document.createElement("div"))
  extra = createRoot(extraHost)
  const render = (next: string) =>
    act(async () => extra?.render(<Segmented label="Mode" value={next} picks={picks} onPick={onPick} />))
  await render(value)
  return {
    render,
    buttons: () => [...extraHost!.querySelectorAll<HTMLButtonElement>('[role="radio"]')],
    checked: () => extraHost!.querySelector('[role="radio"][aria-checked="true"]')?.textContent ?? "",
    click: (label: string) =>
      act(async () => {
        const button = [...extraHost!.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(
          (item) => item.textContent?.trim() === label,
        )
        if (!button) throw new Error(`no ${label} item`)
        button.click()
      }),
  }
}

const flush = () => act(async () => void (await Promise.resolve()))
const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

test("a segmented control moves on the click and stays until the value catches up", async () => {
  const view = await mountSegmented("a", () => new Promise<void>(() => {}))
  expect(view.checked()).toBe("A")
  await view.click("B")
  expect(view.checked()).toBe("B")
})

test("a segmented control holds the picked value after the answer until value changes, then settles after 2000ms", async () => {
  const view = await mountSegmented("a", () => Promise.resolve())
  await view.click("B")
  await flush()
  expect(view.checked()).toBe("B")
  await advance(1500)
  expect(view.checked()).toBe("B")
  await advance(500)
  expect(view.checked()).toBe("A")
})

test("a segmented control does not flash when value catches up while it is held", async () => {
  const view = await mountSegmented("a", () => Promise.resolve())
  await view.click("B")
  await flush()
  await view.render("b")
  expect(view.checked()).toBe("B")
  await advance(2500)
  expect(view.checked()).toBe("B")
})

test("a refused segmented pick rolls back at once", async () => {
  let fail: ((err: Error) => void) | undefined
  const view = await mountSegmented(
    "a",
    () =>
      new Promise<void>((_, reject) => {
        fail = reject
      }),
  )
  await view.click("B")
  expect(view.checked()).toBe("B")
  await act(async () => {
    fail?.(new Error("refused"))
    await Promise.resolve()
  })
  expect(view.checked()).toBe("A")
})

test("changing the mind while a pick is waiting sends the last pick once after the reply", async () => {
  const sent: string[] = []
  let finishB: (() => void) | undefined
  let finishA: (() => void) | undefined
  const view = await mountSegmented("a", (next) => {
    sent.push(next)
    return new Promise<void>((resolve) => {
      if (next === "b") finishB = resolve
      else finishA = resolve
    })
  })
  await view.click("B")
  await view.click("A")
  expect(view.checked()).toBe("A")
  expect(sent).toEqual(["b"])
  await act(async () => {
    finishB?.()
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(sent).toEqual(["b", "a"])
  expect(view.checked()).toBe("A")
  await act(async () => {
    finishA?.()
    await Promise.resolve()
  })
  expect(view.checked()).toBe("A")
})
