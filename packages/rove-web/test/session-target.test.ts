import { afterEach, expect, test } from "bun:test"
import { sessionTarget } from "../src/browser/browser-deliver.ts"
import type { AppModel } from "../src/model.ts"
import { registerTerm } from "../src/terminal/term-control.ts"

const saved = {
  document: globalThis.document,
  getComputedStyle: globalThis.getComputedStyle,
  window: globalThis.window,
}
afterEach(() => Object.assign(globalThis, saved))

test("text goes to the terminal when its touch composer is mounted but not shown", () => {
  const composer = { dataset: { composer: "a/tab-1" } }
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
