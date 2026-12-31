// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { ensureLocale, locale } from "rove-web/src/i18n/index.ts"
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
  id?: string
  title: string
  body: string[]
  options: { label: string; keys: string; checked?: boolean }[]
}

const menu = (
  title: string,
  options: Menu["options"] = [{ label: "Yes", keys: "y" }, { label: "No", keys: "n" }],
  body: string[] = [],
): Menu => ({
  title,
  body,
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

test("the same question with a new body can be answered again", async () => {
  const calls: string[] = []
  const waiting = new Promise(() => {})
  const { render } = await mount(menu("Run?", undefined, ["rm a"]), (key) => {
    calls.push(key)
    return waiting
  })
  await click("Yes")
  await click("No")
  expect(calls).toEqual(["y"])
  await render(menu("Run?", undefined, ["rm b"]))
  await click("Yes")
  expect(calls).toEqual(["y", "y"])
})

test("the ask id identifies the question when its body changes", async () => {
  const calls: string[] = []
  const waiting = new Promise(() => {})
  const ask = (id: string, body: string[]): Menu => ({ id, title: "Run?", body, options: [{ label: "Yes", keys: "y" }, { label: "No", keys: "n" }] })
  const { render } = await mount(ask("a1", ["rm a"]), (key) => {
    calls.push(key)
    return waiting
  })
  await click("Yes")
  await render(ask("a1", ["rm b"]))
  await click("No")
  expect(calls).toEqual(["y"])
  await render(ask("a2", ["rm b"]))
  await click("No")
  expect(calls).toEqual(["y", "n"])
})

test("a resolved answer keeps the menu locked for two seconds, then lets it be answered again", async () => {
  const calls: string[] = []
  await mount(menu("Which?"), (key) => {
    calls.push(key)
    return Promise.resolve()
  })
  await click("Yes")
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
  await click("No")
  expect(calls).toEqual(["y"])
  expect(button("No").getAttribute("aria-disabled")).toBe("true")
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 2100))
  })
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

test("Claude's own last option is in the page's language, a question's own options are not, and each sends what it did", async () => {
  const calls: string[] = []
  await ensureLocale("zh")
  locale.set("zh")
  try {
    const options = ["Type something short", "Red", "Type something else", "Next"].map((label, i) => ({ label, keys: `k${i}` }))
    await mount(menu("Which?", options), (key) => void calls.push(key))
    const shown = [...container.querySelectorAll("button")].map((one) => [one.getAttribute("aria-label"), one.textContent])
    expect(shown).toEqual([
      ["Type something short", "AType something short"],
      ["Red", "BRed"],
      ["用自己的话回答", "C用自己的话回答"],
      ["Next", "DNext"],
    ])
    await click("用自己的话回答")
    expect(calls).toEqual(["k2"])
  } finally {
    locale.set("en")
  }
})
