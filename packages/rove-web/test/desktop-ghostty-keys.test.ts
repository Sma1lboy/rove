import { describe, expect, test } from "bun:test"
import { domMods, domMouseButton, translateKeyEvent } from "../src/desktop-ghostty-keys.ts"
import { hasDesktopTerminal, nativeGhosttyPref } from "../src/desktop-terminal.ts"

describe("desktop-ghostty-keys", () => {
  test("translates printable letters, shifted keys, and control keys into macOS virtual keycodes", () => {
    const a = translateKeyEvent(
      {
        code: "KeyA",
        key: "a",
        repeat: false,
        shiftKey: false,
        ctrlKey: false,
        altKey: false,
        metaKey: false,
        isComposing: false,
      },
      1,
    )
    expect(a).toEqual({
      action: 1,
      keycode: 0x00,
      mods: 0,
      consumedMods: 0,
      text: "a",
      unshiftedCodepoint: 97,
      composing: false,
    })

    const shiftA = translateKeyEvent(
      {
        code: "KeyA",
        key: "A",
        repeat: false,
        shiftKey: true,
        ctrlKey: false,
        altKey: false,
        metaKey: false,
        isComposing: false,
      },
      1,
    )
    expect(shiftA).toEqual({
      action: 1,
      keycode: 0x00,
      mods: 1,
      consumedMods: 1,
      text: "A",
      unshiftedCodepoint: 97,
      composing: false,
    })

    const ctrlC = translateKeyEvent(
      {
        code: "KeyC",
        key: "c",
        repeat: false,
        shiftKey: false,
        ctrlKey: true,
        altKey: false,
        metaKey: false,
        isComposing: false,
      },
      1,
    )
    expect(ctrlC).toEqual({
      action: 1,
      keycode: 0x08,
      mods: 2,
      consumedMods: 0,
      text: undefined,
      unshiftedCodepoint: 99,
      composing: false,
    })

    const enterRepeat = translateKeyEvent(
      {
        code: "Enter",
        key: "Enter",
        repeat: true,
        shiftKey: false,
        ctrlKey: false,
        altKey: false,
        metaKey: false,
        isComposing: false,
      },
      1,
    )
    expect(enterRepeat?.action).toBe(2)
    expect(enterRepeat?.keycode).toBe(0x24)
    expect(enterRepeat?.text).toBeUndefined()
  })

  test("preserves composing flag and ignores unknown keys", () => {
    const composing = translateKeyEvent(
      {
        code: "KeyA",
        key: "a",
        repeat: false,
        shiftKey: false,
        ctrlKey: false,
        altKey: false,
        metaKey: false,
        isComposing: true,
      },
      1,
    )
    expect(composing?.composing).toBe(true)
    expect(
      translateKeyEvent(
        {
          code: "Unidentified",
          key: "Unidentified",
          repeat: false,
          shiftKey: false,
          ctrlKey: false,
          altKey: false,
          metaKey: false,
          isComposing: false,
        },
        1,
      ),
    ).toBeNull()
  })

  test("maps DOM modifier flags and mouse buttons to Ghostty constants", () => {
    expect(domMods({ shiftKey: true, ctrlKey: true, altKey: false, metaKey: true })).toBe(1 | 2 | 8)
    expect(domMouseButton(0)).toBe(1)
    expect(domMouseButton(1)).toBe(3)
    expect(domMouseButton(2)).toBe(2)
  })

  test("defaults native Ghostty preference to OFF and hides availability outside desktop", () => {
    expect(hasDesktopTerminal()).toBe(false)
    expect(nativeGhosttyPref.get()).toBe(false)
  })
})
