// @vitest-environment jsdom
import { QueueRows } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
import { TermComposer } from "rove-web/src/terminal/composer/term-composer.tsx"
import { draftKey, setDraft } from "rove-web/src/terminal/composer/term-drafts.ts"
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

type Reply = (op: string) => unknown

async function chat(reply: Reply) {
  const client = new BridgeClient("ws://test", "test")
  const request = vi.spyOn(client, "request")
  request.mockImplementation((async (op: string) => (await reply(op)) ?? {}) as never)
  const model = new AppModel(client)
  const engine = { id: "claude", protocol: "claude" }
  const queued = (queue: string) => {
    const tabStatus = { "tab-1": { kind: "running", since: 1, queue } }
    model.tasks.set({
      tasks: [{ id: "T1", label: "Fix login", repo: "/w/a", kind: "task", engine, tabStatus }],
    } as never)
  }
  queued("one")
  root = createRoot(container)
  await act(async () => root?.render(<TermComposer model={model} taskId="T1" tabId="tab-1" chat />))
  const button = (name: string) =>
    [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (one) => one.getAttribute("aria-label") === name && !one.closest("[inert]"),
    )
  const press = (name: string, detail = 1) =>
    act(async () => {
      button(name)?.focus()
      button(name)?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail }))
      await flush()
    })
  const box = container.querySelector("textarea") as HTMLTextAreaElement
  const type = async (text: string) => {
    await act(async () => setDraft(draftKey("T1", "tab-1"), text))
  }
  const sent = () => request.mock.calls.filter(([op]) => op === "tab.send").length
  return { box, button, press, type, sent, queued }
}

const held = (cancel: () => unknown): Reply => {
  let waits = true
  return (op) => {
    if (op === "queue.list") return { items: waits ? [{ id: "q-1", tabId: "tab-1", text: "count the orders" }] : [] }
    if (op !== "queue.cancel") return undefined
    const reply = cancel()
    waits = false
    return reply
  }
}
const inRows = () =>
  [...container.querySelectorAll("li")].map((row) => row.textContent).join().split("orders").length - 1

test("Edit moves a waiting message from its row to the box, and the row that closes holds no words", async () => {
  const { box, button, press } = await chat(held(() => ({ cancelled: true })))
  await vi.waitFor(() => expect(button("Edit")).toBeDefined())
  expect(inRows()).toBe(1)
  await press("Edit")
  expect(box.value).toBe("count the orders")
  expect(inRows()).toBe(0)
  expect(container.querySelectorAll("li[aria-hidden]")).toHaveLength(1)
})

test("a row comes back when Remove fails, and otherwise stays away also while a newer list is on its way", async () => {
  const lists: PromiseWithResolvers<unknown>[] = []
  let fail = true
  const waiting = { items: [{ id: "q-1", tabId: "tab-1", text: "count the orders" }] }
  const { button, press, queued } = await chat((op) => {
    if (op === "queue.cancel") {
      if (fail) throw new Error("offline")
      return { cancelled: true }
    }
    if (op !== "queue.list") return undefined
    lists.push(Promise.withResolvers())
    return lists.at(-1)?.promise
  })
  const answer = (at: number, reply: unknown) =>
    act(async () => {
      lists.at(at)?.resolve(reply)
      await flush()
    })
  await answer(0, waiting)
  await press("Remove")
  await answer(-1, waiting)
  expect(button("Remove")).toBeDefined()
  fail = false
  await press("Remove")
  const older = lists.length - 1
  await act(async () => queued("none"))
  expect(lists.length - 1).toBeGreaterThan(older)
  await answer(older, { items: [] })
  expect(button("Remove")).toBeUndefined()
  await answer(-1, { items: [] })
  expect(inRows()).toBe(0)
})

for (const [how, detail] of [["mouse", 1], ["key", 0]] as const)
  test(`the box has the keyboard after Stop and Send, by ${how}`, async () => {
    const stop = Promise.withResolvers<unknown>()
    const { box, press, type } = await chat((op) => (op === "tab.interrupt" ? stop.promise : { delivered: true }))
    await press("Stop", detail)
    expect(document.activeElement).toBe(box)
    await act(async () => stop.resolve({}))
    expect(document.activeElement).toBe(box)
    box.blur()
    await type("one more thing")
    const send = container.querySelector("button[type=submit]")?.getAttribute("aria-label") ?? ""
    await press(send, detail)
    expect(document.activeElement).toBe(box)
  })

test("Stop leaves the keyboard down on a touch screen, and with a field the person went to meanwhile", async () => {
  const stop = Promise.withResolvers<unknown>()
  const { box, press } = await chat((op) => (op === "tab.interrupt" ? stop.promise : undefined))
  window.matchMedia = (() => ({ matches: true, addEventListener() {}, removeEventListener() {} })) as never
  await press("Stop")
  expect(document.activeElement).not.toBe(box)
  const other = document.body.appendChild(document.createElement("input"))
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
  other.focus()
  await act(async () => stop.resolve({}))
  expect(document.activeElement).toBe(other)
})

test("Enter held down on Stop does not send the words that are still in the box", async () => {
  const { box, press, type, sent } = await chat(() => undefined)
  await type("not sent yet")
  await press("Stop", 0)
  expect(document.activeElement).toBe(box)
  const enter = (repeat: boolean) =>
    act(async () => box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", repeat, bubbles: true, cancelable: true })))
  await enter(true)
  expect([box.value, sent()]).toEqual(["not sent yet", 0])
  await enter(false)
  expect(sent()).toBe(1)
})
