// @vitest-environment jsdom
import { Select } from "@sma1lboy/rove-ui/select.tsx"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, test } from "vitest"

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) as never
Element.prototype.scrollIntoView = () => {}
const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined

afterEach(async () => {
  await act(async () => root?.unmount())
})

test("pressing a dropdown's button while its menu is open closes the menu and leaves it closed", async () => {
  root = createRoot(container)
  const picks = [
    { value: "s", label: "Small" },
    { value: "m", label: "Medium" },
  ]
  await act(async () => root?.render(<Select label="Size" value="s" picks={picks} onPick={() => {}} />))
  const button = container.querySelector("button")!
  const press = async () => {
    for (const type of ["pointerdown", "mousedown", "mouseup", "click"])
      await act(async () => {
        button.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }))
      })
  }
  const menus = () => document.querySelectorAll('[role="menu"]').length
  await press()
  expect(menus()).toBe(1)
  await press()
  expect(menus()).toBe(0)
  await press()
  expect(menus()).toBe(1)
})
