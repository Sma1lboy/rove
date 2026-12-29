// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { WaitingMark } from "rove-web/src/rail/status/waiting-mark.tsx"
import { afterEach, expect, test, vi } from "vitest"

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
let root: ReturnType<typeof createRoot> | undefined
const container = document.createElement("div")
document.body.append(container)

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  container.replaceChildren()
  vi.restoreAllMocks()
})

test("a waiting row keeps its status mark until the delayed dots arrive", async () => {
  root = createRoot(container)
  await act(async () =>
    root?.render(
      <WaitingMark waiting="Saving">
        <span data-mark="status">status</span>
      </WaitingMark>,
    ),
  )
  expect(container.querySelector('[data-mark="status"]')).not.toBeNull()
  const dots = container.querySelector('[title="Saving"]')
  expect(dots).not.toBeNull()
  expect(dots?.className).toContain("fade-in_140ms_ease-out_300ms_backwards")
  await act(async () =>
    root?.render(
      <WaitingMark>
        <span data-mark="status">status</span>
      </WaitingMark>,
    ),
  )
  expect(container.querySelector('[data-mark="status"]')).not.toBeNull()
  expect(container.querySelector('[title="Saving"]')).toBeNull()
})
