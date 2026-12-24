// @vitest-environment jsdom
import { rowsIn } from "@sma1lboy/rove-ui/motion.tsx"
import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, test } from "vitest"

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
let still = false
window.matchMedia = () => ({ matches: still, addEventListener() {}, removeEventListener() {} }) as never
const delays: unknown[] = []
Element.prototype.animate = ((_: unknown, options: KeyframeAnimationOptions) => delays.push(options.delay)) as never

afterEach(() => {
  still = false
  delays.length = 0
})

const list = () => {
  const el = document.createElement("div")
  el.innerHTML = "<button><span>row</span></button>".repeat(7)
  return el
}

test("rows arrive 30 ms apart up to the fifth, and the rest come with it", () => {
  rowsIn(list())
  expect(delays).toEqual([0, 30, 60, 90, 120, 120, 120])
})

test("rows are simply there when the person asked for less motion", () => {
  still = true
  rowsIn(list())
  expect(delays).toEqual([])
})

test("a switch is marked as pressed from the pointer going down until it lifts or the gesture is taken over", async () => {
  const box = document.body.appendChild(document.createElement("div"))
  const root = createRoot(box)
  await act(async () => root.render(<Switch on={false} />))
  const el = box.querySelector("button") as HTMLButtonElement
  const send = (type: string, button = 0) =>
    act(async () => {
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, button }))
    })
  for (const end of ["pointerup", "pointercancel"]) {
    await send("pointerdown")
    expect(el.dataset.press).toBe("")
    await send(end)
    expect(el.dataset.press).toBeUndefined()
  }
  await send("pointerdown", 2)
  expect(el.dataset.press).toBeUndefined()
  await act(async () => root.unmount())
})
