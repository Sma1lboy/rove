import { expect, test } from "bun:test"
import { addRules } from "../src/capabilities/editing-style.ts"
import { candidates, forget, matchFresh, matched } from "../src/css/match.ts"
import { flushStyle } from "../src/css/restyle.ts"
import { document } from "../src/dom/document.ts"
import "../src/dom/window.ts"

test("a class name seen for the first time renews only the styles that waited for it", () => {
  addRules(".t-outer .t-inner { color: red } .t-other { color: blue }")
  forget()
  document.body.innerHTML = `<div id="up"><p class="t-inner"></p></div><p class="t-other"></p>`
  const inner = document.querySelector(".t-inner"),
    other = document.querySelector(".t-other")
  flushStyle()
  const before = matched(inner),
    kept = candidates(other)
  expect(candidates(inner).list.some((e) => e.need.includes("t-outer"))).toBe(false)

  document.querySelector("#up").className = "t-outer"
  expect(candidates(other)).toBe(kept)
  expect(candidates(inner).list.some((e) => e.need.includes("t-outer"))).toBe(true)
  flushStyle()
  expect(inner.mk).not.toBe(before)
  expect(inner.C.sp.get("color")).toBe("red")
  expect(inner.mk).toBe(matchFresh(inner))
  expect(candidates(other)).toBe(kept)
})

test("a pseudo-element can wait for two different ancestor classes in turn", () => {
  addRules('.t-parent .t-middle .t-leaf::before { content: "ready" }')
  forget()
  document.body.innerHTML = '<div id="parent"><div id="middle"><p class="t-leaf"></p></div></div>'
  const leaf = document.querySelector(".t-leaf")
  flushStyle()
  expect(leaf.pb).toBeUndefined()
  document.querySelector("#middle").className = "t-middle"
  flushStyle()
  expect(leaf.pb).toBeUndefined()
  document.querySelector("#parent").className = "t-parent"
  flushStyle()
  expect(leaf.pb?.text).toBe("ready")
  expect(matched(leaf, "before")).toBe(matchFresh(leaf, "before"))
})
