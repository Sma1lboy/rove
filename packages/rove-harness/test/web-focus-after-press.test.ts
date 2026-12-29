// @vitest-environment jsdom
import { focusAfterPress } from "@sma1lboy/rove-ui/lib/focus-after-press.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const container = document.createElement("div")
document.body.append(container)

beforeEach(() => {
  container.replaceChildren()
})

afterEach(() => {
  container.replaceChildren()
  vi.restoreAllMocks()
})

test("a press on a touch screen never focuses the text box", () => {
  const field = document.createElement("textarea")
  container.append(field)
  const focus = vi.spyOn(field, "focus")
  focusAfterPress(field, container, true)
  expect(focus).not.toHaveBeenCalled()
  expect(document.activeElement).not.toBe(field)
})

test("a press leaves the caret in another field alone", () => {
  const other = document.createElement("input")
  const card = document.createElement("div")
  const field = document.createElement("textarea")
  card.append(field)
  container.append(other, card)
  other.focus()
  focusAfterPress(field, card, false)
  expect(document.activeElement).toBe(other)
  expect(document.activeElement).not.toBe(field)
})

test("focus moves when the body or the pressed card has it", () => {
  const card = document.createElement("div")
  const field = document.createElement("textarea")
  card.append(field)
  container.append(card)
  focusAfterPress(field, card, false)
  expect(document.activeElement).toBe(field)
  const other = document.createElement("input")
  container.append(other)
  other.focus()
  focusAfterPress(field, card, false)
  expect(document.activeElement).toBe(other)
})
