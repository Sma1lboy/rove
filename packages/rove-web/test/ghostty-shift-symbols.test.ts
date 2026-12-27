import { expect, test } from "bun:test"
import type { KeyInput } from "@gespenst/core/headless"
import { type DomParts, bindTerminalDom } from "../src/ghostty/dom.ts"

function terminalInChromium() {
  const input = Object.assign(new EventTarget(), { value: "" })
  const keys: KeyInput[] = []
  let text = ""
  const nothing = () => {}
  bindTerminalDom({ root: new EventTarget(), input } as unknown as DomParts, {
    getLayout: nothing as never,
    onFocus: nothing,
    onKey: (key) => keys.push(key),
    onText: (typed) => {
      text += typed
    },
    onPaste: nothing,
    onPointer: nothing,
    onPointerRelease: nothing,
    onWheel: nothing,
    focus: nothing,
  })
  let dropNext = false
  const press = (key: string, code: string, held: Partial<KeyboardEvent> = {}) => {
    const mods = { shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, repeat: false, ...held }
    const e = Object.assign(new Event("keydown", { cancelable: true }), {
      key,
      code,
      getModifierState: () => false,
      ...mods,
    })
    dropNext = !input.dispatchEvent(e)
    return dropNext
  }
  const commit = (char: string) => {
    const dropped = dropNext
    dropNext = false
    if (dropped) return
    input.value += char
    input.dispatchEvent(Object.assign(new Event("input"), { inputType: "insertText", data: char }))
  }
  return { press, commit, keys, text: () => text }
}

test("a symbol an input method commits while Shift is held arrives on the first press", () => {
  const term = terminalInChromium()
  term.press("Shift", "ShiftLeft", { shiftKey: true })
  term.commit("？")
  expect(term.text()).toBe("？")
  term.commit("！")
  expect(term.text()).toBe("？！")
  expect(term.keys.map((key) => key.code)).toEqual(["ShiftLeft"])
})

test("a key the terminal sends itself stays cancelled, and so does Alt, which opens a browser menu", () => {
  const term = terminalInChromium()
  expect(term.press("?", "Slash", { shiftKey: true })).toBe(true)
  term.commit("?")
  expect(term.press("Alt", "AltLeft", { altKey: true })).toBe(true)
  expect(term.press("ArrowUp", "ArrowUp")).toBe(true)
  expect(term.text()).toBe("")
})
