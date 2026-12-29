// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { InboxPeek } from "rove-web/src/inbox/inbox-peek.tsx"
import { AppModel } from "rove-web/src/model.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
  Element.prototype.scrollIntoView = () => {}
})
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
let root: ReturnType<typeof createRoot> | undefined
const container = document.createElement("div")
document.body.append(container)

beforeEach(() => {
  document.body.replaceChildren(container)
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  container.replaceChildren()
  vi.restoreAllMocks()
})

const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve()
}

const gate = {
  id: "g-1",
  taskId: "T1",
  tabId: "tab-1",
  question: "PR is green. Merge it?",
  context: "All checks passed.",
  options: [
    { key: "merge", label: "Only shadcn's", detail: "Squash into main" },
    { key: "wait", label: "Wait for review" },
  ],
  recommended: "merge",
  status: "open",
  createdAt: "2026-12-21T00:00:00.000Z",
  label: "Alfred",
}

test("answering a gate keeps focus on the picked option and moves it to the message box", async () => {
  const answer = Promise.withResolvers<unknown>()
  const client = new BridgeClient("ws://test", "test")
  vi.spyOn(client, "request").mockImplementation(((op: string) => {
    if (op === "gate.answer") return answer.promise
    return Promise.resolve({ lines: [], gates: [] })
  }) as never)
  const model = new AppModel(client)
  model.tasks.set({ tasks: [{ id: "T1", label: "Alfred" }], gates: [gate], attention: [] } as never)
  const field = () => container.querySelector("form textarea") as HTMLTextAreaElement
  const option = () =>
    [...container.querySelectorAll<HTMLButtonElement>("button")].find((el) => el.getAttribute("aria-label") === "Only shadcn's")!
  root = createRoot(container)
  await act(async () =>
    root?.render(
      <InboxPeek
        model={model}
        taskId="T1"
        tabId="tab-1"
        mode="gate"
        gates={[gate] as never}
        onOpenTab={() => {}}
        onReplied={() => {}}
      />,
    ),
  )
  await act(async () => flush())
  const picked = option()
  await act(async () => {
    picked.focus()
    picked.click()
  })
  expect(document.activeElement).toBe(picked)
  expect(option().getAttribute("aria-busy")).toBe("true")
  expect([...container.querySelectorAll("button")].some((el) => el.getAttribute("aria-disabled") === "true")).toBe(true)
  await act(async () => {
    answer.resolve({ delivered: true })
    await flush()
  })
  expect(document.activeElement).toBe(field())
})

test("answering a gate leaves focus alone on touch and when typing elsewhere", async () => {
  const original = window.matchMedia
  const setup = async () => {
    const answer = Promise.withResolvers<unknown>()
    const client = new BridgeClient("ws://test", "test")
    vi.spyOn(client, "request").mockImplementation(((op: string) => {
      if (op === "gate.answer") return answer.promise
      return Promise.resolve({ lines: [], gates: [] })
    }) as never)
    const model = new AppModel(client)
    model.tasks.set({ tasks: [{ id: "T1", label: "Alfred" }], gates: [gate], attention: [] } as never)
    root = createRoot(container)
    await act(async () =>
      root?.render(
        <InboxPeek
          model={model}
          taskId="T1"
          tabId="tab-1"
          mode="gate"
          gates={[gate] as never}
          onOpenTab={() => {}}
          onReplied={() => {}}
        />,
      ),
    )
    await act(async () => flush())
    return answer
  }
  try {
    window.matchMedia = ((query: string) => ({
      matches: query.includes("coarse"),
      addEventListener() {},
      removeEventListener() {},
    })) as never
    const touchAnswer = await setup()
    const touchOption = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (el) => el.getAttribute("aria-label") === "Only shadcn's",
    )!
    await act(async () => touchOption.click())
    await act(async () => {
      touchAnswer.resolve({ delivered: true })
      await flush()
    })
    expect(document.activeElement).not.toBe(container.querySelector("form textarea"))
    await act(async () => root?.unmount())
    root = undefined
    container.replaceChildren()
    window.matchMedia = original

    const fieldAnswer = await setup()
    const option = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (el) => el.getAttribute("aria-label") === "Only shadcn's",
    )!
    await act(async () => option.click())
    const other = document.createElement("input")
    document.body.append(other)
    other.focus()
    await act(async () => {
      fieldAnswer.resolve({ delivered: true })
      await flush()
    })
    expect(document.activeElement).toBe(other)
  } finally {
    window.matchMedia = original
  }
})
