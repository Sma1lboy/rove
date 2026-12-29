// @vitest-environment jsdom
import { QueueRows } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { act } from "react"
import { createRoot } from "react-dom/client"
import type { AppModel } from "rove-web/src/model.ts"
import { hiddenQueued } from "rove-web/src/transcript/queue/hidden.ts"
import { useQueue } from "rove-web/src/transcript/queue/queue-list.tsx"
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
  hiddenQueued.set(new Set())
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  document.body.replaceChildren()
  hiddenQueued.set(new Set())
  vi.restoreAllMocks()
})

const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve()
}

test("editing a queued row dots only the edit button, ignores the other and returns focus on mouse remove", async () => {
  const onEdit = vi.fn()
  const onRemove = vi.fn()
  root = createRoot(container)
  const item = { id: "q1", text: "later" }
  const render = (busy: "edit" | "remove" | null) =>
    act(async () => {
      root?.render(
        <form>
          <textarea />
          <QueueRows
            items={[item]}
            name="Queued"
            tag="Queued"
            editLabel="Edit"
            removeLabel="Remove"
            busy={() => busy}
            onEdit={onEdit}
            onRemove={onRemove}
          />
        </form>,
      )
    })
  await render("edit")
  const edit = container.querySelector('[aria-label="Edit"]') as HTMLButtonElement
  const remove = container.querySelector('[aria-label="Remove"]') as HTMLButtonElement
  expect(edit.getAttribute("aria-busy")).toBe("true")
  expect(edit.querySelector('[class*="fade-out_120ms_ease-in_300ms_forwards"]')).not.toBeNull()
  expect(edit.querySelector('[class*="fade-in_140ms_ease-out_300ms_backwards"]')).not.toBeNull()
  expect(remove.getAttribute("aria-busy")).toBeNull()
  expect(remove.querySelector('[class*="fade-out_120ms_ease-in_300ms_forwards"]')).toBeNull()
  await act(async () => edit.click())
  expect(onEdit).not.toHaveBeenCalled()
  await act(async () => remove.click())
  expect(onRemove).not.toHaveBeenCalled()
  await render(null)
  await act(async () => edit.click())
  expect(onEdit).toHaveBeenCalledTimes(1)
  const field = container.querySelector("textarea") as HTMLTextAreaElement
  await act(async () => {
    remove.focus()
    remove.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }))
  })
  expect(onRemove).toHaveBeenCalledTimes(1)
  expect(document.activeElement).toBe(field)
})

test("removing a queued row on touch or while another field has focus leaves focus alone", async () => {
  const onRemove = vi.fn()
  root = createRoot(container)
  const item = { id: "q1", text: "later" }
  const render = () =>
    act(async () => {
      root?.render(
        <form>
          <textarea />
          <QueueRows
            items={[item]}
            name="Queued"
            tag="Queued"
            editLabel="Edit"
            removeLabel="Remove"
            busy={() => null}
            onRemove={onRemove}
          />
        </form>,
      )
    })
  await render()
  const field = container.querySelector("textarea") as HTMLTextAreaElement
  window.matchMedia = (() => ({ matches: true, addEventListener() {}, removeEventListener() {} })) as never
  const remove = container.querySelector('[aria-label="Remove"]') as HTMLButtonElement
  await act(async () => {
    remove.focus()
    remove.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }))
  })
  expect(document.activeElement).not.toBe(field)

  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
  const other = document.createElement("input")
  container.append(other)
  other.focus()
  await act(async () => remove.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })))
  expect(document.activeElement).toBe(other)
  expect(document.activeElement).not.toBe(field)
})

test("cancelling for an edit answers before the list refresh finishes", async () => {
  const cancel = Promise.withResolvers<unknown>()
  const list = Promise.withResolvers<unknown>()
  const model = {
    client: {
      request: vi.fn((op: string) => (op === "queue.cancel" ? cancel.promise : list.promise)),
    },
  } as unknown as AppModel
  let run: ((id: string, hide?: boolean) => Promise<boolean>) | undefined
  function Harness() {
    const q = useQueue(model, "T1", "tab-1", undefined, false)
    run = q.cancel
    return null
  }
  root = createRoot(container)
  await act(async () => root?.render(<Harness />))
  let settled: boolean | undefined
  const result = run!("q1", false).then((value) => {
    settled = value
    return value
  })
  await act(async () => flush())
  expect(settled).toBeUndefined()
  await act(async () => {
    cancel.resolve({ cancelled: true })
    await flush()
  })
  expect(settled).toBe(true)
  expect(hiddenQueued.get().has("q1")).toBe(true)
  await act(async () => {
    list.resolve({ items: [] })
    await flush()
  })
  expect(hiddenQueued.get().has("q1")).toBe(false)
  await expect(result).resolves.toBe(true)
})
