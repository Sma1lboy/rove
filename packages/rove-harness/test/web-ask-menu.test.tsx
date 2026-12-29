// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { ScreenBlocks } from "rove-web/src/transcript/screen-chat-view.tsx"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
})
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let root: ReturnType<typeof createRoot> | undefined
let container: HTMLDivElement

beforeEach(() => {
  container = document.body.appendChild(document.createElement("div"))
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

type Menu = {
  title: string
  body: string[]
  options: { label: string; keys: string; checked?: boolean }[]
}

const menu = (title: string, options: Menu["options"] = [{ label: "Yes", keys: "y" }, { label: "No", keys: "n" }]): Menu => ({
  title,
  body: [],
  options,
})

const button = (label: string) =>
  [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (one) => one.getAttribute("aria-label") === label,
  )!

const click = (label: string) => act(async () => button(label).click())

async function mount(next: Menu, onAnswer: (keys: string) => unknown, skip?: string) {
  root = createRoot(container)
  const render = (value: Menu) =>
    act(async () =>
      root?.render(<ScreenBlocks blocks={[]} details={new Map()} menu={value} onAnswer={onAnswer} skip={skip} />),
    )
  await render(next)
  return { render }
}

test("a single-choice question sends one answer and ignores another pick while it waits", async () => {
  const calls: string[] = []
  const waiting = new Promise(() => {})
  await mount(menu("Which?"), (key) => {
    calls.push(key)
    return waiting
  })
  await click("Yes")
  await click("No")
  await click("Yes")
  expect(calls).toEqual(["y"])
  expect(button("Yes").getAttribute("aria-busy")).toBe("true")
  expect(button("Yes").className).toContain("bg-primary-soft")
  expect(button("No").getAttribute("aria-disabled")).toBe("true")
})

test("a refused answer lets the next pick through", async () => {
  const calls: string[] = []
  let refuse = true
  const onAnswer = (key: string) => {
    calls.push(key)
    return refuse ? Promise.reject(new Error("gone")) : Promise.resolve()
  }
  await mount(menu("Which?"), onAnswer)
  await click("Yes")
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
  refuse = false
  await click("No")
  expect(calls).toEqual(["y", "n"])
})

test("a multi-select question stays open and sends each toggle", async () => {
  const calls: string[] = []
  const waiting = new Promise(() => {})
  await mount(
    menu("Pick", [
      { label: "One", keys: "1", checked: false },
      { label: "Two", keys: "2", checked: true },
    ]),
    (key) => {
      calls.push(key)
      return waiting
    },
  )
  await click("One")
  await click("One")
  await click("Two")
  expect(calls).toEqual(["1", "1", "2"])
})

test("a new question lets the same option be picked again", async () => {
  const calls: string[] = []
  const waiting = new Promise(() => {})
  const { render } = await mount(menu("First?"), (key) => {
    calls.push(key)
    return waiting
  })
  await click("Yes")
  await click("No")
  expect(calls).toEqual(["y"])
  await render(menu("Second?"))
  await click("No")
  expect(calls).toEqual(["y", "n"])
})

test("skipping a question sends once while it waits", async () => {
  const calls: string[] = []
  const waiting = new Promise(() => {})
  await mount(
    menu("Which?"),
    (key) => {
      calls.push(key)
      return waiting
    },
    "deny",
  )
  const skip = () => container.querySelector<HTMLButtonElement>("[data-tp-part=live-menu-skip]")!
  await act(async () => skip().click())
  await act(async () => skip().click())
  expect(calls).toEqual(["deny"])
  expect(skip().getAttribute("aria-disabled")).toBe("true")
})
