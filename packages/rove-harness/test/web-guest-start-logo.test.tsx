// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { GuestNotice } from "rove-web/src/relay/guest-notice.tsx"
import { handOff } from "rove-web/src/relay/relay-handoff.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) as never
Object.defineProperty(document, "fonts", { value: { status: "loaded" } })
Element.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 80, height: 20 }) as DOMRect
Element.prototype.animate = (() => ({ finished: Promise.resolve() })) as never

beforeEach(() => {
  document.body.innerHTML = '<div id="root"><div id="relay-logo"></div></div>'
})
afterEach(() => vi.useRealTimers())

const logo = () => document.getElementById("relay-logo")
const twoFrames = () => act(() => vi.advanceTimersByTimeAsync(50))

test("the start logo leaves a guest's name form at once, and waits on a page that shows nothing yet", async () => {
  vi.useFakeTimers()
  handOff()
  await twoFrames()
  expect(logo()).not.toBeNull()
  await act(async () =>
    createRoot(document.getElementById("root") as HTMLElement).render(<GuestNotice title="Come in" />),
  )
  await twoFrames()
  expect(logo()).toBeNull()
})
