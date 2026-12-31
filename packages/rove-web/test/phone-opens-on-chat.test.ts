import { expect, test } from "bun:test"

const kept = new Map<string, string>()
const storage = {
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => void kept.set(key, value),
  removeItem: (key: string) => void kept.delete(key),
}
Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: storage })
const { createStore } = await import("../src/store.ts")
const { narrowBackTo, narrowTo, narrowView, openNarrowView, settleNarrowView, viewBehind } = await import(
  "../src/panels/panel-layout.ts"
)

const fresh = async (visit: string) =>
  (await import(`../src/panels/phone-chat-first.ts?${visit}`)) as typeof import("../src/panels/phone-chat-first.ts")
const model = {
  selection: createStore({ taskId: "T", tabId: "tab-1" }),
  tasks: createStore({
    tasks: [
      { id: "T", engine: { protocol: "claude" } },
      { id: "K", engine: { protocol: "kimi" } },
    ],
  }),
  tabs: createStore({}),
} as unknown as Parameters<typeof import("../src/panels/phone-chat-first.ts").opensInChat>[0]

test("on a phone a session opens on Chat until the person turns that off or switches the session to its terminal", async () => {
  const { opensInChat, setPhoneChatFirst } = await fresh("first")
  const open = (id: string, way = opensInChat) => {
    openNarrowView(id, "tab-1", way(model, id, "tab-1"))
    return narrowView.get()
  }
  expect(open("T")).toBe("chat")
  expect(open("K")).toBe("terminal")
  narrowTo("K", "terminal")
  open("T")
  narrowTo("T", "terminal")
  expect(open("T")).toBe("terminal")
  setPhoneChatFirst(model, true)
  expect(open("T")).toBe("chat")
  setPhoneChatFirst(model, false)
  expect(open("T", (await fresh("reload")).opensInChat)).toBe("terminal")
})

test("Back from a panel leads to the view the session would open on, and pins nothing", async () => {
  const { opensInChat, setPhoneChatFirst } = await fresh("back")
  setPhoneChatFirst(model, true)
  kept.set("rove.web.phoneView", JSON.stringify({ "N::tab-1": "files" }))
  const back = () => {
    const view = viewBehind("N", false)
    if (view) narrowBackTo("N", view)
    return narrowView.get()
  }
  openNarrowView("N", "tab-1", true)
  expect(narrowView.get()).toBe("files")
  expect(back()).toBe("chat")
  narrowTo("N", "files")
  settleNarrowView("N", "tab-1", false)
  expect(narrowView.get()).toBe("files")
  expect(back()).toBe("chat")
  settleNarrowView("N", "tab-1", false)
  expect(narrowView.get()).toBe("terminal")
  openNarrowView("T", "tab-1", opensInChat(model, "T", "tab-1"))
  setPhoneChatFirst(model, false)
  expect(narrowView.get()).toBe("terminal")
  openNarrowView("N", "tab-1", false)
  narrowTo("N", "files")
  openNarrowView("N", "tab-1", false)
  expect(back()).toBe("terminal")
})

test("a view the person chose stays, whatever the engine asks", () => {
  openNarrowView("C", "tab-1", true)
  narrowTo("C", "terminal")
  settleNarrowView("C", "tab-1", true)
  expect(narrowView.get()).toBe("terminal")
})
