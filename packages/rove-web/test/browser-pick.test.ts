import { describe, expect, test } from "bun:test"
import { PICK_SOURCE, formatPick, paddedRect, reactOf, selectorOf } from "../src/browser/browser-pick-page.ts"

interface Fake {
  tagName: string
  id: string
  parentElement: Fake | null
  children: Fake[]
  ownerDocument: { getElementById(id: string): unknown }
}

function tree() {
  const byId = new Map<string, Fake>()
  const doc = { getElementById: (id: string) => byId.get(id) ?? null }
  const el = (tagName: string, parent: Fake | null, id = ""): Fake => {
    const node: Fake = { tagName, id, parentElement: parent, children: [], ownerDocument: doc }
    parent?.children.push(node)
    if (id && !byId.has(id)) byId.set(id, node)
    return node
  }
  return el
}

describe("selectorOf", () => {
  test("walks to the nearest unique id and numbers same-tag siblings", () => {
    const el = tree()
    const html = el("HTML", null)
    const body = el("BODY", html)
    const app = el("DIV", body, "app")
    const list = el("UL", app)
    el("LI", list)
    const second = el("LI", list)
    const button = el("BUTTON", second)
    expect(selectorOf(button)).toBe("#app > ul > li:nth-of-type(2) > button")
  })

  test("a duplicated id is not trusted as an anchor", () => {
    const el = tree()
    const html = el("HTML", null)
    const body = el("BODY", html)
    el("SPAN", body, "dup")
    const second = el("SPAN", body, "dup")
    expect(selectorOf(second)).toBe("body > span:nth-of-type(2)")
  })
})

describe("reactOf", () => {
  test("names the nearest component and the JSX source of the host element", () => {
    function SaveButton() {}
    const owner = { type: SaveButton, return: null }
    const host = { type: "button", return: owner, _debugSource: { fileName: "src/save.tsx", lineNumber: 42 } }
    expect(reactOf({ __reactFiber$abc: host })).toEqual({ component: "SaveButton", source: "src/save.tsx:42" })
  })

  test("unwraps memo/forwardRef and prefers displayName", () => {
    const inner = Object.assign(() => null, { displayName: "Fancy" })
    const host = { type: "div", return: { type: { $$typeof: "memo", type: inner }, return: null } }
    expect(reactOf({ __reactFiber$x: host })).toEqual({ component: "Fancy" })
  })

  test("a non-React element yields nothing", () => {
    expect(reactOf({})).toEqual({})
  })
})

test("paddedRect pads and clamps to the viewport", () => {
  expect(paddedRect({ x: 5, y: 100, width: 50, height: 20 }, { width: 60, height: 800 }, 10)).toEqual({
    x: 0,
    y: 90,
    width: 60,
    height: 40,
  })
})

test("formatPick writes the page, selector, element, component and text, skipping what's absent", () => {
  const base = {
    url: "http://localhost:5173/",
    selector: "#app > button",
    tag: "button",
    attrs: { "aria-label": "Save" },
    text: "Save changes",
    rect: { x: 10, y: 20, width: 120, height: 32 },
    viewport: { width: 1280, height: 800 },
  }
  expect(formatPick({ ...base, component: "SaveButton", source: "src/save.tsx:42" })).toBe(
    [
      "Picked element on http://localhost:5173/",
      "selector: #app > button",
      'element: <button aria-label="Save">',
      "component: SaveButton (src/save.tsx:42)",
      'text: "Save changes"',
      "box: 120×32 at (10, 20) in a 1280×800 viewport",
      "",
    ].join("\n"),
  )
  expect(formatPick({ ...base, text: "" })).not.toContain("component:")
})

test("the injected source parses as one expression", () => {
  expect(() => new Function(`return ${PICK_SOURCE}`)).not.toThrow()
})
