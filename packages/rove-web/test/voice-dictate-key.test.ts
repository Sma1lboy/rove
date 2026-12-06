import { expect, test } from "bun:test"
import { otherModifierHeld } from "../src/voice/dictate-key.ts"

const press = (mods: Partial<KeyboardEvent>) =>
  ({ metaKey: false, altKey: false, ctrlKey: false, shiftKey: false, ...mods }) as KeyboardEvent

test("a chord with another modifier does not dictate, the key's own modifier does", () => {
  expect(otherModifierHeld(press({ metaKey: true }), "MetaRight")).toBe(false)
  expect(otherModifierHeld(press({ metaKey: true, shiftKey: true }), "MetaRight")).toBe(true)
  expect(otherModifierHeld(press({ ctrlKey: true }), "F13")).toBe(true)
  expect(otherModifierHeld(press({}), "CapsLock")).toBe(false)
})
