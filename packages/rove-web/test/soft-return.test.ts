import { expect, test } from "bun:test"
import { listenForReturn } from "../src/soft-return.ts"

test("a mobile Return sends after candidate confirmation and leaves Shift+Enter alone", () => {
  let sent = 0
  const field = Object.assign(new EventTarget(), { form: { requestSubmit: () => sent++ } })
  const dispose = listenForReturn(field as unknown as HTMLTextAreaElement)
  const input = (inputType: string, isComposing = false) =>
    field.dispatchEvent(Object.assign(new Event("beforeinput", { cancelable: true }), { inputType, isComposing }))
  field.dispatchEvent(new Event("compositionstart"))
  expect(input("insertLineBreak")).toBe(true)
  field.dispatchEvent(new Event("compositionend"))
  expect(input("insertText")).toBe(true)
  expect(input("insertParagraph", true)).toBe(true)
  expect(sent).toBe(0)
  field.dispatchEvent(Object.assign(new Event("keydown"), { keyCode: 229, shiftKey: false }))
  expect(input("insertLineBreak")).toBe(false)
  expect(sent).toBe(1)
  field.dispatchEvent(Object.assign(new Event("keydown"), { shiftKey: true }))
  expect(input("insertLineBreak")).toBe(true)
  field.dispatchEvent(Object.assign(new Event("keyup"), { shiftKey: false }))
  expect(input("insertParagraph")).toBe(false)
  dispose()
  expect(input("insertParagraph")).toBe(true)
  expect(sent).toBe(2)
})
