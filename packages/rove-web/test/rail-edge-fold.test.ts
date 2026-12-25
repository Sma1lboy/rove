import { afterEach, expect, test } from "bun:test"

Object.defineProperty(globalThis, "window", { value: globalThis, configurable: true })
const { foldFromEdge, railFolded, railWidth } = await import("../src/rail/rail-layout.ts")

const page = new EventTarget()
const press = (clientX: number) =>
  page.dispatchEvent(Object.assign(new Event("pointerdown", { cancelable: true }), { clientX }))

afterEach(() => {
  railFolded.set(false)
  railWidth.set(null)
})

test("one press on the list's edge folds it at once", () => {
  foldFromEdge(280, page)
  expect(railFolded.get()).toBe(true)
})

test("a second press on the same spot brings the list back at its default width", () => {
  railWidth.set(420)
  foldFromEdge(420, page)
  press(422)
  expect([railFolded.get(), railWidth.get()]).toEqual([false, null])
})

test("a press somewhere else after folding leaves the list folded and its width kept", () => {
  railWidth.set(420)
  foldFromEdge(420, page)
  expect(press(900)).toBe(true)
  expect([railFolded.get(), railWidth.get()]).toEqual([true, 420])
})
