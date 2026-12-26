// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { conversationDrafts, editDraft, newConversation, startConversation } from "rove-web/src/bots/conversations/conversations.ts"
import { NewConversation } from "rove-web/src/bots/conversations/new-conversation.tsx"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
import { afterEach, expect, test, vi } from "vitest"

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

const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined
afterEach(async () => {
  await act(async () => root?.unmount())
  conversationDrafts.set({})
  newConversation.set(null)
  vi.restoreAllMocks()
})

test("a conversation is created by its first message; a refusal keeps the words, the engine and the switch", async () => {
  const bot = { id: "B1", label: "Clio", repo: "/r/bots/clio", connector: "bot" }
  const client = new BridgeClient("ws://test", "test")
  let refuse = true
  const request = vi.spyOn(client, "request").mockImplementation((async (op: string) => {
    if (op === "task.tabs") return { tabs: [] }
    if (op !== "bots.chatNew") return { engines: [] }
    if (refuse) throw new Error("offline")
    return { taskId: "C1" }
  }) as never)
  const model = new AppModel(client)
  model.tasks.set({ tasks: [bot], gates: [], attention: [] } as never)
  const created = () => request.mock.calls.flatMap(([op, args]) => (op === "bots.chatNew" ? [args] : []))
  const field = () => container.querySelector("textarea") as HTMLTextAreaElement
  const enter = () =>
    act(async () => void field().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })))

  startConversation(model, bot as never)
  root = createRoot(container)
  await act(async () => root?.render(<NewConversation model={model} task={bot as never} />))
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(field(), "Plan Kyoto\nin March")
    field().dispatchEvent(new Event("input", { bubbles: true }))
    editDraft("B1", { pins: { engine: "codex" }, bring: true })
  })
  await act(async () => startConversation(model, bot as never))
  expect(created()).toEqual([])

  await enter()
  expect(field().value).toBe("Plan Kyoto\nin March")
  expect(newConversation.get()).toBe("B1")

  refuse = false
  await enter()
  const asked = { taskId: "B1", title: "Plan Kyoto", engine: "codex", bring: true }
  expect(created()).toEqual([asked, asked])
  expect(field().value).toBe("")
  expect(newConversation.get()).toBeNull()
  expect(model.selection.get().taskId).toBe("C1")
  expect(conversationDrafts.get()).toEqual({})
})
