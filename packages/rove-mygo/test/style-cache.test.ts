import { afterAll, beforeAll, expect, test } from "bun:test"
import { keptComps } from "../src/css/cascade.ts"
import { flushStyle, onDirty, schedule } from "../src/css/restyle.ts"
import { document, window } from "../src/dom/document.ts"
import { hooks } from "../src/dom/hooks.ts"
import "../src/dom/window.ts"

const { __flushStyle, getComputedStyle } = window
const oldComputed = hooks.computed
const oldSchedule = schedule

beforeAll(async () => {
  onDirty(() => {})
  window.__flushStyle ??= flushStyle
  await import("../src/css/computed-style.ts")
})

afterAll(() => {
  document.body.innerHTML = ""
  hooks.computed = oldComputed
  window.getComputedStyle = getComputedStyle
  window.__flushStyle = __flushStyle
  onDirty(oldSchedule)
})

const panel = (style: string) => {
  document.body.innerHTML = `<div style="${style}"><p class="flex"><b class="p-2">text</b></p></div>`
  flushStyle()
}
const inside = (name: string) => window.getComputedStyle(document.querySelector("b")).getPropertyValue(name)

test("a variable nobody reads does not keep every style below it once more", () => {
  panel("--task-ink:#100000")
  const before = keptComps()
  for (let i = 0; i < 50; i++) panel(`--task-ink:#${100001 + i}`)
  expect(keptComps()).toBe(before)
  window.__rest()
  expect(keptComps()).toBe(before)
})

test("a variable is right for whoever reads it, first or later", () => {
  panel("--late-ink:#200000")
  expect(inside("--late-ink")).toBe("#200000")
  panel("--late-ink:#200001")
  expect(inside("--late-ink")).toBe("#200001")

  panel("--drawn-ink:#300000")
  document.querySelector("b").style.color = "var(--drawn-ink)"
  expect(inside("color")).toBe("#300000ff")
})

test("a new inline reference updates the computed transform immediately", () => {
  panel("--shift:12px")
  document.querySelector("b").style.transform = "translateX(var(--shift))"
  expect(inside("transform")).toBe("matrix(1, 0, 0, 1, 12, 0)")
  document.querySelector("div").style.setProperty("--shift", "17px")
  expect(inside("transform")).toBe("matrix(1, 0, 0, 1, 17, 0)")
})

test("at rest the styles go once there are many, and what is on the page keeps its own", () => {
  panel("--many-ink:#199999")
  inside("--many-ink")
  for (let i = 0; i < 2500; i++) panel(`--many-ink:#${200000 + i}`)
  expect(keptComps()).toBeGreaterThan(4000)
  window.__rest()
  expect(keptComps()).toBe(0)
  expect(inside("--many-ink")).toBe("#202499")
  window.__rest()
  expect(keptComps()).toBe(0)
})
