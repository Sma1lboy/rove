// @vitest-environment jsdom
import { hideTip, installTooltips } from "@sma1lboy/rove-ui/tooltip.ts"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { locale } from "rove-web/src/i18n/index.ts"
import { InboxDialog } from "rove-web/src/inbox/inbox-view.tsx"
import { AppModel } from "rove-web/src/model.ts"
import { FolderBrowser } from "rove-web/src/new-session/new-session-folder-browser.tsx"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

vi.hoisted(() => {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: () => null, setItem() {}, removeItem() {} },
  })
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) as never
  Element.prototype.scrollIntoView = () => {}
  for (const side of ["clientWidth", "clientHeight"])
    Object.defineProperty(document.documentElement, side, { configurable: true, value: 1000 })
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
beforeEach(() => {
  vi.useFakeTimers()
  locale.set("zh")
  installTooltips()
})
afterEach(async () => {
  hideTip()
  await act(async () => root?.unmount())
  container.replaceChildren()
  vi.useRealTimers()
  vi.restoreAllMocks()
  locale.set("en")
})

const ROW = 30
const placed = (el: Element, top: number, left = 0, width = 300, height = ROW) => {
  el.getBoundingClientRect = () => new DOMRect(left, top, width, height)
  Object.defineProperty(el, "offsetHeight", { configurable: true, value: height })
}
const tip = () => document.querySelector<HTMLElement>("#rove-tip[data-open=true]")
async function rest(el: Element) {
  await act(async () => {
    const over = new MouseEvent("pointerover", { bubbles: true })
    Object.assign(over, { pointerType: "mouse" })
    el.dispatchEvent(over)
    await vi.advanceTimersByTimeAsync(1000)
  })
  return tip()?.textContent ?? null
}
async function leave(el: Element) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body }))
    await vi.advanceTimersByTimeAsync(1000)
  })
}
const cut = (el: Element) => Object.defineProperty(el, "scrollWidth", { configurable: true, value: 900 })

function app(answer: (op: string) => unknown = () => new Promise(() => {})) {
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation(((op: string) => Promise.resolve(answer(op))) as never)
  return new AppModel(client)
}
const show = async (page: React.ReactNode) => {
  root = createRoot(container)
  await act(async () => root?.render(page))
}

test("an inbox row says nothing in a tip that it says itself, and its name in full only when it is cut off", async () => {
  const model = app()
  const tasks = ["Fix login", "Write the page"].map((label, i) => ({ id: `T${i}`, label, branch: label, repo: "/w/a", kind: "task" }))
  const states = ["turn_complete", "turn_failed"]
  const attention = tasks.map(({ id }, i) => ({ episodeKey: id, taskId: id, tabId: null, state: states[i], unread: true, at: i + 1 }))
  model.tasks.set({ tasks, gates: [], attention } as never)
  await show(<InboxDialog model={model} />)
  const rows = [...document.querySelectorAll("[data-inbox-main]")]
  expect(rows).toHaveLength(2)
  for (const row of rows) expect(await rest(row)).toBeNull()
  const done = rows.find((row) => row.textContent?.includes("Fix login")) as Element
  expect(done.textContent).toContain("前往验收")
  expect(done.querySelector(".sr-only")?.textContent).toBe("前往验收")
  const name = [...done.querySelectorAll("span")].find((el) => el.textContent === "Fix login") as Element
  cut(name)
  placed(name, 200)
  expect(await rest(name)).toBe("Fix login")
})

test("choosing a folder shows no path over the list, and a cut-off name in full below its own row", async () => {
  const folders = { base: "/work/", dir: "/work", names: ["marketing-site", "payments-api"], git: ["marketing-site"] }
  await show(<FolderBrowser model={app(() => folders)} start="/work/" onUse={() => {}} onBack={() => {}} />)
  const rows = [...container.querySelectorAll("button")].filter((row) => /^(?:marketing|payments)/.test(row.textContent ?? ""))
  expect(rows).toHaveLength(2)
  for (const row of rows) expect(await rest(row)).toBeNull()
  const [, row] = rows as [Element, Element]
  const name = row.querySelector("span") as Element
  cut(name)
  name.setAttribute("style", "overflow: hidden")
  placed(row, 300)
  expect(await rest(row)).toBe("payments-api/")
  expect(Number.parseInt(tip()?.style.top ?? "0", 10)).toBeGreaterThanOrEqual(300 + ROW)
})

test("a tip that says more than its row, and an icon's, open below the row they belong to", async () => {
  await show(
    <ul>
      <li>
        <button type="button" title="/home/me/work/shop">
          shop
        </button>
        <button type="button" title="Archive" aria-label="Archive" />
      </li>
    </ul>,
  )
  placed(container.querySelector("li") as Element, 100)
  for (const button of container.querySelectorAll("button")) {
    placed(button, 105, 0, 80, 20)
    expect(await rest(button)).toBe(button.dataset.tip)
    expect(Number.parseInt(tip()?.style.top ?? "0", 10)).toBeGreaterThanOrEqual(100 + ROW)
    await leave(button)
  }
})
