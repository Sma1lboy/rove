import { beforeEach, expect, test } from "bun:test"
import { document } from "../src/dom/document.ts"
import "../src/dom/window.ts"
import { moveFocus, tabStops } from "../src/dom/focus.ts"
import { DocumentSelection, Range } from "../src/dom/selection.ts"
import { addDefaultAction, dispatchWithDefault } from "../src/host/default-actions.ts"

const G = globalThis as any
const page = (html: string) => {
  document.body.innerHTML = html
  return document.body
}
const $ = (selector: string) => document.querySelector(selector)

beforeEach(() => {
  document.active = null
})

test("an event captures down, bubbles up, and stops where it is told", () => {
  page(`<div id="a"><p id="b"><i id="c"></i></p></div>`)
  const seen: string[] = []
  for (const id of ["a", "b", "c"]) {
    $(`#${id}`).addEventListener("ping", () => seen.push(`${id} down`), true)
    $(`#${id}`).addEventListener("ping", () => seen.push(`${id} up`))
  }
  $("#c").dispatchEvent(new G.Event("ping", { bubbles: true }))
  expect(seen).toEqual(["a down", "b down", "c down", "c up", "b up", "a up"])
  seen.length = 0
  $("#b").addEventListener("ping", (e: any) => e.stopPropagation(), true)
  $("#c").dispatchEvent(new G.Event("ping", { bubbles: true }))
  expect(seen).toEqual(["a down", "b down"])
})

test("a default action runs unless the page prevents it", () => {
  page(`<button id="go"></button>`)
  const ran: string[] = []
  addDefaultAction("poke", (target) => {
    ran.push(target.id)
    return true
  })
  const poke = () => new G.Event("poke", { bubbles: true, cancelable: true })
  dispatchWithDefault($("#go"), poke())
  document.addEventListener("poke", (e: any) => e.preventDefault(), { once: true })
  dispatchWithDefault($("#go"), poke())
  expect(ran).toEqual(["go"])
})

test("focus tells the element it leaves, then the one it enters", () => {
  page(`<input id="a"><input id="b">`)
  const seen: string[] = []
  for (const type of ["focus", "blur", "focusin", "focusout"])
    document.addEventListener(type, (e: any) => seen.push(`${type} ${e.target.id}`), true)
  moveFocus($("#a"))
  moveFocus($("#b"))
  expect(seen).toEqual(["focus a", "focusin a", "blur a", "focusout a", "focus b", "focusin b"])
  expect(document.activeElement.id).toBe("b")
})

test("Tab stops follow tabindex, then the document, and skip what cannot take the focus", () => {
  page(`<a id="a" tabindex="0"></a><input id="b" disabled><button id="c"></button><div id="d" tabindex="-1"></div>
    <div inert><button id="e"></button></div><div id="f" tabindex="2"></div><div id="g" tabindex="1"></div>`)
  expect(tabStops(document.body).map((el) => el.id)).toEqual(["g", "f", "a", "c"])
})

test("a selection reads the text between its ends, whichever comes first", () => {
  page(`<p id="a">one <b>two</b> three</p><p id="b">four</p>`)
  const selection = new DocumentSelection()
  const first = $("#a").firstChild
  const last = $("#b").firstChild
  selection.setBaseAndExtent(first, 1, last, 2)
  expect(selection.toString()).toBe("ne two threefo")
  selection.setBaseAndExtent(last, 2, first, 1)
  expect(selection.toString()).toBe("ne two threefo")
  expect(selection.getRangeAt(0).startContainer).toBe(first)
  expect(selection.type).toBe("Range")
  expect(selection.containsNode($("b"))).toBe(true)
  selection.collapse(first, 2)
  expect([selection.isCollapsed, selection.rangeCount, selection.toString()]).toEqual([true, 1, ""])
  selection.removeAllRanges()
  expect(selection.rangeCount).toBe(0)
})

test("a range over an element's contents holds its text", () => {
  page(`<div><p id="a">x<i>y</i></p>z</div>`)
  const range = new Range()
  range.selectNodeContents($("#a"))
  expect(range.toString()).toBe("xy")
  range.setStartAfter($("#a"))
  expect(range.collapsed).toBe(true)
})

test("a change of the selection is told once", async () => {
  page(`<p id="a">text</p>`)
  let told = 0
  document.addEventListener("selectionchange", () => told++)
  const selection = new DocumentSelection()
  selection.collapse($("#a").firstChild, 1)
  selection.extend($("#a").firstChild, 3)
  await Promise.resolve()
  await Promise.resolve()
  expect(told).toBe(1)
})

test("btoa and atob go there and back, and refuse what a browser refuses", async () => {
  await import("../src/globals/encoding.ts")
  const G = globalThis as any
  const bytes = String.fromCharCode(...Array.from({ length: 256 }, (_, i) => i))
  expect(G.btoa("hello")).toBe("aGVsbG8=")
  expect(G.atob(G.btoa(bytes))).toBe(bytes)
  expect(() => G.btoa("中")).toThrow()
  expect(() => G.atob("a")).toThrow()
})

test("drawn text maps back to its source, with spaces taken together", async () => {
  const { keptOf } = await import("../src/box/text-map.ts")
  expect(keptOf("  a \n b", "a b")).toEqual([2, 3, 6])
  expect(keptOf("one", "ONE")).toEqual([0, 1, 2])
})

test("spaces alone are dropped, except where they are kept as written", async () => {
  const { blank } = await import("../src/box/tree.ts")
  const { compute } = await import("../src/css/cascade.ts")
  const spaces = (style: Record<string, string>) => {
    const el = page("<div>  </div>").firstElementChild
    el.C = compute("", new Map(Object.entries(style)), null, true)
    return blank(el.firstChild)
  }
  expect(spaces({})).toBe(true)
  expect(spaces({ "white-space": "pre" })).toBe(false)
  expect(spaces({ "white-space": "pre", display: "flex" })).toBe(true)
})

test("a field without a type says what a browser says, and React listens to it", () => {
  const types = page(`<input><input type=""><input type="CHECKBOX"><textarea></textarea><select></select>`).children
  expect(types.map((el: any) => el.type)).toEqual(["text", "text", "checkbox", "textarea", "select-one"])
  types[0].type = "search"
  expect(types[0].getAttribute("type")).toBe("search")
})
