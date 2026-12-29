import { afterEach, expect, test } from "bun:test"
import { deliverToSession, sessionTarget } from "../src/browser/browser-deliver.ts"
import type { AppModel } from "../src/model.ts"
import { registerTerm } from "../src/terminal/term-control.ts"
import { dialog, toasts } from "../src/ui.ts"

const saved = {
  document: globalThis.document,
  getComputedStyle: globalThis.getComputedStyle,
  window: globalThis.window,
  navigator: globalThis.navigator,
  HTMLElement: globalThis.HTMLElement,
}
afterEach(() => Object.assign(globalThis, saved))

test("text goes to the terminal when its touch composer is mounted but not shown", () => {
  let behind = false
  const composer = { dataset: { composer: "a/tab-1" }, closest: () => (behind ? {} : null) }
  let display = "none"
  Object.assign(globalThis, {
    document: { querySelectorAll: () => [composer] },
    getComputedStyle: () => ({ display }),
  })
  const off = registerTerm({ stream: "a::tab-1" } as never)
  const kind = () => sessionTarget({} as AppModel, "a", { tabId: "tab-1" })?.kind
  expect(kind()).toBe("terminal")
  display = "flex"
  expect(kind()).toBe("composer")
  behind = true
  expect(kind()).toBe("terminal")
  off()
})

test("on a touch screen text waits in the engine tab's message box, whatever page is open", () => {
  let touch = true
  Object.assign(globalThis, {
    document: { querySelectorAll: () => [] },
    window: { matchMedia: () => ({ matches: touch }) },
  })
  const tabs = [
    { id: "tab-1", kind: "engine" },
    { id: "tab-2", kind: "shell" },
  ]
  const model = { tabs: { get: () => ({ a: tabs }) } } as unknown as AppModel
  const offs = tabs.map((tab) => registerTerm({ stream: `a::${tab.id}` } as never))
  const kind = (tabId: string) => sessionTarget(model, "a", { tabId })?.kind
  expect(kind("tab-1")).toBe("composer")
  expect(kind("tab-2")).toBe("terminal")
  touch = false
  expect(kind("tab-1")).toBe("terminal")
  for (const off of offs) off()
})

test("text the terminal will not take is not typed into it, and lands on the clipboard", async () => {
  const typed: string[] = []
  const copied: string[] = []
  const asked: unknown[] = []
  let focused = 0
  let atMenu = false
  Object.assign(globalThis, {
    document: { querySelectorAll: () => [] },
    window: { matchMedia: () => ({ matches: false }), setTimeout: () => 0 },
  })
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    writable: true,
    value: { clipboard: { writeText: async (text: string) => void copied.push(text) } },
  })
  const off = registerTerm({
    stream: "a::tab-1::leaf-2",
    input: (text: string) => typed.push(text),
    paste: (text: string) => typed.push(text),
    focus: () => focused++,
  } as never)
  const model = {
    client: {
      request: async (op: string, args: unknown) => {
        asked.push([op, args])
        return { pasted: false }
      },
    },
    tabs: { get: () => ({ a: [{ id: "tab-1", kind: "engine" }] }) },
    tasks: {
      get: () => ({
        tasks: [{ id: "a", tabStatus: atMenu ? { "tab-1": { kind: "needs-input", pane: "leaf-2" } } : {} }],
      }),
    },
    remote: { get: () => [] },
  } as unknown as AppModel
  const text = "a.ts:1-2\nrm x\n"
  const send = () => deliverToSession(model, "a", { text, submit: true, tabId: "tab-1::leaf-2" })
  expect(await send()).toBe("refused")
  expect(asked).toEqual([["term.paste", { taskId: "a", tabId: "tab-1", leafId: "leaf-2", text }]])
  expect(copied).toEqual([text])
  expect(toasts.get().at(-1)?.tone).toBe("error")
  atMenu = true
  expect(await send()).toBe("refused")
  expect(asked).toHaveLength(1)
  expect(copied).toEqual([text, text])
  Object.assign(navigator, { clipboard: undefined })
  Object.assign(globalThis, { HTMLElement: class {} })
  expect(await send()).toBe("refused")
  expect(dialog.get()).not.toBeNull()
  dialog.set(null)
  expect({ typed, focused }).toEqual({ typed: [], focused: 0 })
  off()
})
