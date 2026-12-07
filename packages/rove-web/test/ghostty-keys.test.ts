import { expect, test } from "bun:test"
import { KeyModifiers } from "@gespenst/core/headless"
import { keyModifiers } from "../src/ghostty/dom.ts"

test("keyModifiers carries shift, ctrl, alt and meta without CapsLock or NumLock lock bits", () => {
  const bare = {
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    getModifierState: (key: string) => key === "CapsLock" || key === "NumLock",
  }
  expect(keyModifiers(bare)).toBe(0)

  const chord = {
    shiftKey: true,
    ctrlKey: true,
    altKey: true,
    metaKey: true,
    getModifierState: () => true,
  }
  expect(keyModifiers(chord)).toBe(KeyModifiers.shift | KeyModifiers.control | KeyModifiers.alt | KeyModifiers.meta)
})
