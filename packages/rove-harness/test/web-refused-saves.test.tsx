// @vitest-environment jsdom
import { act, type ReactElement } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, test, vi } from "vitest"
import { openOwnerLook } from "rove-web/src/bots/bot-owner.tsx"
import { botFaces } from "rove-web/src/bots/face/face-cache.ts"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { AppModel } from "rove-web/src/model.ts"
import { ModsView } from "rove-web/src/mods/mods-view.tsx"
import { ChatConnector } from "rove-web/src/settings/settings-chat-connectors.tsx"
import { dialog, modFocus } from "rove-web/src/ui.ts"

vi.hoisted(() => {
  for (const name of ["localStorage", "sessionStorage"]) {
    const values = new Map<string, string>()
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
        clear: () => values.clear(),
      },
    })
  }
  window.matchMedia = (query) => ({ matches: query.includes("reduced-motion"), addEventListener() {}, removeEventListener() {} }) as never
  Element.prototype.scrollIntoView = () => {}
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready: Promise.resolve() } })
})

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  localStorage.clear()
  sessionStorage.clear()
  vi.restoreAllMocks()
})


type Reply = (op: string, args: Record<string, unknown>) => unknown

async function show(view: (model: AppModel) => ReactElement, reply: Reply) {
  const client = new BridgeClient("ws://test", "test")
  const model = new AppModel(client)
  const sent: Record<string, unknown>[] = []
  vi.spyOn(client, "request").mockImplementation((async (op: string, args: Record<string, unknown>) => {
    if (/chatUpdate|submit|LookSet/.test(op)) sent.push(args)
    return reply(op, args)
  }) as never)
  const element = view(model)
  root = createRoot(container)
  await act(async () => root?.render(element))
  return sent
}
const type = (input: HTMLInputElement, text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
const key = (input: HTMLInputElement, name: string) =>
  act(async () => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }))
  })
const field = () => document.querySelector<HTMLInputElement>("input:not([type=hidden]):not([type=color])")
const button = (text: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.includes(text))

test("a connector's allowed person stays in the field until the save is accepted", async () => {
  const saves: PromiseWithResolvers<unknown>[] = []
  const sent = await show(
    (model) => <ChatConnector model={model} id="lark" />,
    (op) => {
      if (op === "connectors.chat")
        return { connectors: [{ id: "lark", connected: true, connectable: true, allow: ["ou_1"], tone: "plain" }] }
      const save = Promise.withResolvers<unknown>()
      saves.push(save)
      return save.promise
    },
  )
  await act(async () => button("Add")?.click())
  const input = field()!
  await type(input, "ou_2")
  await key(input, "Enter")
  await key(input, "Enter")
  await act(async () => input.blur())
  expect(sent).toEqual([{ id: "lark", allow: ["ou_1", "ou_2"] }])
  await act(async () => saves[0]?.reject(new Error("refused")))
  expect(field()?.value).toBe("ou_2")

  await key(field()!, "Enter")
  await act(async () => saves[1]?.resolve({}))
  expect(field()).toBeNull()

  await act(async () => button("Add")?.click())
  await key(field()!, "Enter")
  expect(field()).toBeNull()
  expect(sent).toHaveLength(2)
})

test("text for a mod stays in its field when the mod refuses it, and is cleared once it is taken", async () => {
  modFocus.set("demo")
  let refuse = true
  await show(
    (model) => {
      model.mods.set([{ plugin: "demo", id: "main", title: "Demo", tree: { type: "input", key: "note" } }])
      return <ModsView model={model} />
    },
    () => {
      if (refuse) throw new Error("refused")
      return {}
    },
  )
  await type(field()!, "a long note")
  await act(async () => field()?.form?.requestSubmit())
  expect(field()?.value).toBe("a long note")
  refuse = false
  await act(async () => field()?.form?.requestSubmit())
  expect(field()?.value).toBe("")
})

test("a refused face goes back to the one that was saved", async () => {
  botFaces.set({})
  const sent = await show(
    (model) => {
      openOwnerLook(model)
      return <>{dialog.get()}</>
    },
    (op) => {
      if (op === "bots.ownerLookSet") throw new Error("refused")
      return {}
    },
  )
  const owner = () => Object.values(botFaces.get())[0]?.look
  await act(async () => document.querySelector<HTMLElement>("[data-owner-look] [aria-pressed]")?.click())
  expect(sent).toHaveLength(1)
  expect(owner() ?? null).toBeNull()
})
