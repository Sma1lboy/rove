// @vitest-environment jsdom
import { ConfirmDialog } from "@sma1lboy/rove-ui/dialog.tsx"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
  Element.prototype.scrollIntoView = () => {}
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

test("ConfirmDialog keeps the pressed button focused with three dots and cannot be closed while busy", async () => {
  let reject: ((err: Error) => void) | undefined
  let calls = 0
  const onConfirm = () => {
    calls++
    return new Promise<void>((_, rej) => {
      reject = rej
    })
  }
  root = createRoot(container)
  await act(async () =>
    root?.render(
      <ConfirmDialog
        title="Remove it"
        body="This cannot be undone."
        confirmLabel="Remove"
        onConfirm={onConfirm}
        onClose={() => {}}
      />,
    ),
  )
  const button = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Remove")!
  expect(button).toBeDefined()
  expect(document.activeElement).toBe(button)

  await act(async () => button.click())
  expect(button.getAttribute("aria-busy")).toBe("true")
  expect(document.activeElement).toBe(button)

  await act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
  })
  expect(document.querySelector("dialog[open]")).not.toBeNull()

  await act(async () => {
    reject?.(new Error("refused"))
    await Promise.resolve()
    await Promise.resolve()
  })
  expect(document.body.textContent).toContain("refused")
  expect(button.getAttribute("aria-busy")).toBeNull()

  await act(async () => button.click())
  expect(calls).toBe(2)
})
