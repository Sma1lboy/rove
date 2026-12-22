import { afterEach, expect, test } from "bun:test"
import { sessionTarget } from "../src/browser/browser-deliver.ts"
import type { AppModel } from "../src/model.ts"
import { registerTerm } from "../src/terminal/term-control.ts"

const saved = { document: globalThis.document, getComputedStyle: globalThis.getComputedStyle }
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
