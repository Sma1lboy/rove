// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { BrowserView } from "rove-web/src/browser/browser-view.tsx"
import { AppModel } from "rove-web/src/model.ts"
import { afterEach, expect, test, vi } from "vitest"

vi.hoisted(() => {
  for (const name of ["localStorage", "sessionStorage"])
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: { getItem: () => null, setItem() {}, removeItem() {} },
    })
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) as never
  HTMLCanvasElement.prototype.getContext = () => null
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
afterEach(async () => {
  await act(async () => root?.unmount())
  vi.restoreAllMocks()
})

const ROOT = "/home/kim/.rove/worktrees/shop/grebe"
const nothing = () => {}
async function open(path: string) {
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation((() => new Promise(() => {})) as never)
  const model = new AppModel(client)
  const moves = vi.fn()
  root = createRoot(container)
  await act(async () =>
    root?.render(
      <BrowserView
        model={model}
        taskId="T1"
        tab={{ id: "t1", urls: [`file:${path}`], at: 0 } as never}
        root={ROOT}
        shown
        restored={false}
        onClose={nothing}
        onNavigate={moves}
        onFollow={nothing}
        onStep={nothing}
      />,
    ),
  )
  return { bar: container.querySelector("input.browser-url") as HTMLInputElement, moves }
}

test.each([
  ["index.html", "index.html"],
  ["site/index.html", "site/index.html"],
  [`${ROOT}/site/index.html`, "site/index.html"],
  ["/etc/nginx/index.html", "/etc/nginx/index.html"],
  [`${ROOT}-2/index.html`, `${ROOT}-2/index.html`],
])("the address of %s reads %s", async (path, reads) => {
  expect((await open(path)).bar.value).toBe(reads)
})

test("a click into the address gives the whole path to copy, and Enter there stays on the file", async () => {
  const { bar, moves } = await open("site/index.html")
  await act(async () => bar.focus())
  expect(bar.value).toBe(`${ROOT}/site/index.html`)
  await act(async () => bar.form?.requestSubmit())
  expect(moves).not.toHaveBeenCalled()
  expect(bar.getAttribute("aria-invalid")).toBe("false")
  await act(async () => bar.blur())
  expect(bar.value).toBe("site/index.html")
})
