import { describe, expect, test } from "bun:test"
import {
  attachGhosttyInput,
  domMods,
  domMouseButton,
  imeInput,
  isModifierKey,
  translateKeyEvent,
} from "../src/terminal/desktop/desktop-ghostty-keys.ts"
import { hasDesktopTerminal, nativeGhosttyPref } from "../src/terminal/desktop/desktop-terminal.ts"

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

  test("a pinyin composition sends nothing but the preedit until it commits, then sends the word once", () => {
    const { sent, ime } = record()
    ime.start()
    ime.update("w")
    ime.input("insertCompositionText", "w")
    ime.update("wo")
    ime.input("insertCompositionText", "wo")
    ime.input("insertCompositionText", "我")
    ime.end("我")
    expect(sent).toEqual(["preedit:w", "preedit:wo", "preedit:null", "text:我"])
    expect(ime.composing()).toBe(false)
  })

  test("text the system inserts without a composition reaches the terminal", () => {
    const { sent, ime } = record()
    ime.input("insertText", "，")
    expect(sent).toEqual(["text:，"])
  })

  test("a cancelled composition clears the preedit and sends nothing", () => {
    const { sent, ime } = record()
    ime.start()
    ime.update("w")
    ime.end("")
    expect(sent).toEqual(["preedit:w", "preedit:null"])
  })
})

describe("desktop ghostty dictation", () => {
  const DEL = "\x7f"
  const wire = () => {
    const area = Object.assign(new EventTarget(), { value: "" })
    const sent: string[] = []
    const input = attachGhosttyInput(area as unknown as HTMLTextAreaElement, area as unknown as HTMLElement, {
      preedit: () => {},
      text: (text) => sent.push(text),
      bytes: (data) => sent.push(data),
    })
    const edit = (inputType: string, data: string | null, value: string) => {
      area.dispatchEvent(new Event("beforeinput"))
      area.value = value
      area.dispatchEvent(Object.assign(new Event("input"), { inputType, data, isComposing: false }))
    }
    return { area, sent, input, edit }
  }

  test("dictation that rewrites the word it just typed sends backspaces and the new word, not the phrase again", () => {
    const { sent, edit } = wire()
    edit("insertText", "hello wurld", "hello wurld")
    edit("insertReplacementText", "world", "hello world")
    expect(sent).toEqual(["hello wurld", `${DEL.repeat(4)}orld`])
  })

  test("a typed key ends the dictated run: the next insertion is not diffed against the old one", () => {
    const { area, sent, input, edit } = wire()
    edit("insertText", "first", "first")
    input.typed()
    expect(area.value).toBe("")
    edit("insertText", "second", "second")
    expect(sent).toEqual(["first", "second"])
  })
})
