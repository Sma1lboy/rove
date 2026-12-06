import { describe, expect, test } from "bun:test"
import { domMods, domMouseButton, imeInput, isModifierKey, translateKeyEvent } from "../src/desktop-ghostty-keys.ts"
import { hasDesktopTerminal, nativeGhosttyPref } from "../src/desktop-terminal.ts"

describe("desktop-ghostty-keys", () => {
  test("the numeric keypad types: its Enter is a key, and a key with no macOS keycode is not sent as A", () => {
    const press = (code: string, key: string) =>
      translateKeyEvent(
        {
          code,
          key,
          repeat: false,
          shiftKey: false,
          ctrlKey: false,
          altKey: false,
          metaKey: false,
          isComposing: false,
        },
        1,
      )
    expect(press("NumpadEnter", "Enter")).toMatchObject({ keycode: 76 })
    expect(press("Numpad5", "5")).toMatchObject({ keycode: 87, text: "5" })
    expect(press("", "é")).toMatchObject({ keycode: 0xffff, text: "é" })
  })

  test("a modifier pressed alone reaches the terminal, so ⌘ lights up the link under the pointer", () => {
    const meta = translateKeyEvent(
      {
        code: "MetaLeft",
        key: "Meta",
        repeat: false,
        shiftKey: false,
        ctrlKey: false,
        altKey: false,
        metaKey: true,
        isComposing: false,
      },
      1,
    )
    expect(meta).toMatchObject({ keycode: 55, mods: 8 })
    expect(isModifierKey("MetaLeft")).toBe(true)
    expect(isModifierKey("KeyA")).toBe(false)
  })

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

describe("desktop ghostty input method", () => {
  const record = () => {
    const sent: string[] = []
    const ime = imeInput({
      preedit: (text) => sent.push(`preedit:${text}`),
      text: (text) => sent.push(`text:${text}`),
    })
    return { sent, ime }
  }

  test("a pinyin composition leaves the field alone until it commits, then sends the word once", () => {
    const { sent, ime } = record()
    const field = { value: "" }
    ime.start()
    ime.update("w")
    field.value = "w"
    ime.input(field)
    expect(field.value).toBe("w")
    ime.update("wo")
    field.value = "wo"
    ime.input(field)
    expect(field.value).toBe("wo")
    field.value = "我"
    ime.input(field)
    ime.end("我", field)
    expect(sent).toEqual(["preedit:w", "preedit:wo", "preedit:null", "text:我"])
    expect(field.value).toBe("")
    expect(ime.composing()).toBe(false)
  })

  test("text the system inserts without a composition reaches the terminal", () => {
    const { sent, ime } = record()
    const field = { value: "，" }
    ime.input(field)
    expect(sent).toEqual(["text:，"])
    expect(field.value).toBe("")
  })

  test("a cancelled composition clears the preedit and sends nothing", () => {
    const { sent, ime } = record()
    const field = { value: "w" }
    ime.start()
    ime.update("w")
    ime.end("", field)
    expect(sent).toEqual(["preedit:w", "preedit:null"])
  })
})
