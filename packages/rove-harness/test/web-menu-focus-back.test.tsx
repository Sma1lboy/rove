// @vitest-environment jsdom
import { Menu, type MenuState } from "@sma1lboy/rove-ui/menu.tsx"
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
  root = undefined
  container.replaceChildren()
})

test("picking a menu item gives focus back to the element focused when the menu opened", async () => {
  let active: Element | null = null
  root = createRoot(container)
  await act(async () =>
    root?.render(
      <>
        <button type="button">row</button>
        <Menu state={null} onClose={() => {}} />
      </>,
    ),
  )
  const button = container.querySelector("button")!
  button.focus()
  expect(document.activeElement).toBe(button)
  const state: MenuState = {
    x: 0,
    y: 0,
    items: [{ label: "Pin", run: () => (active = document.activeElement) }],
  }
  await act(async () =>
    root?.render(
      <>
        <button type="button">row</button>
        <Menu state={state} onClose={() => {}} />
      </>,
    ),
  )
  const item = document.querySelector('[role="menuitem"]') as HTMLButtonElement
  item.focus()
  await act(async () => {
    item.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
  })
  expect(active).toBe(button)
  expect(document.activeElement).toBe(button)
})

test("picking a menu item with focus on the body does not throw", async () => {
  ;(document.activeElement as HTMLElement | null)?.blur()
  let ran = false
  const state: MenuState = { x: 0, y: 0, items: [{ label: "Pin", run: () => (ran = true) }] }
  root = createRoot(container)
  await act(async () => root?.render(<Menu state={state} onClose={() => {}} />))
  const item = document.querySelector('[role="menuitem"]') as HTMLButtonElement
  item.focus()
  await act(async () => {
    item.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
  })
  expect(ran).toBe(true)
})
