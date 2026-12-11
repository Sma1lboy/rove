import { expect, test } from "bun:test"
import type { GhosttyTerminal } from "../src/ghostty/terminal.ts"
import { createCopyHold } from "../src/term-copy.ts"
import { attachGhosttyCopy } from "../src/term-ghostty-copy.ts"

test("an engine's copy on mouse release waits for the copy chord; one after a key is written at once", () => {
  const copied: string[] = []
  let at = 0
  const hold = createCopyHold(
    (text) => void copied.push(text),
    () => at,
  )

  hold.press()
  hold.release()
  at += 20
  hold.osc52("selected")
  expect(copied).toEqual([])
  expect(hold.text()).toBe("selected")

  hold.key()
  hold.osc52("asked for")
  expect(copied).toEqual(["asked for"])

  hold.press()
  expect(hold.text()).toBe("")
})

test("a copy the engine made in the past is not copied again when its history replays", () => {
  const g = globalThis as { document?: unknown }
  const hadDocument = g.document !== undefined
  if (!hadDocument) g.document = { addEventListener() {}, removeEventListener() {} }
  const copied: string[] = []
  let onClipboard: (req: { contents: { mime: string; data: Uint8Array }[] }) => void = () => {}
  let replaying = true
  const detach = attachGhosttyCopy({
    el: { addEventListener() {}, removeEventListener() {} } as unknown as HTMLElement,
    gterm: {
      on: (_: string, fn: typeof onClipboard) => {
        onClipboard = fn
        return { dispose() {} }
      },
    } as unknown as GhosttyTerminal,
    getSelection: () => "",
    clearSelection() {},
    sendInput() {},
    copyText: async (text) => copied.push(text) > 0,
    pasteImage: async () => {},
    replaying: () => replaying,
  })
  const write = (text: string) =>
    onClipboard({ contents: [{ mime: "text/plain", data: new TextEncoder().encode(text) }] })

  write("from history")
  replaying = false
  write("just now")
  detach()
  if (!hadDocument) g.document = undefined

  expect(copied).toEqual(["just now"])
})

test("Command-Backspace in a terminal deletes to the start of the line, as a macOS terminal does", () => {
  const g = globalThis as { document?: unknown }
  const hadDocument = g.document !== undefined
  if (!hadDocument) g.document = { addEventListener() {}, removeEventListener() {} }
  const sent: string[] = []
  let onKeyDown: (e: KeyboardEvent) => void = () => {}
  const detach = attachGhosttyCopy({
    el: {
      addEventListener(type: string, fn: (e: KeyboardEvent) => void) {
        if (type === "keydown") onKeyDown = fn
      },
      removeEventListener() {},
    } as unknown as HTMLElement,
    gterm: { on: () => ({ dispose() {} }) } as unknown as GhosttyTerminal,
    getSelection: () => "",
    clearSelection() {},
    sendInput: (data) => void sent.push(data),
    copyText: async () => true,
    pasteImage: async () => {},
    replaying: () => false,
  })
  const press = (over: Partial<KeyboardEvent>) => {
    let prevented = false
    onKeyDown({
      type: "keydown",
      key: "Backspace",
      code: "Backspace",
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      preventDefault: () => {
        prevented = true
      },
      stopImmediatePropagation() {},
      ...over,
    } as KeyboardEvent)
    return prevented
  }

  expect(press({ metaKey: true })).toBe(true)
  expect(press({})).toBe(false)
  expect(press({ altKey: true })).toBe(false)
  detach()
  if (!hadDocument) g.document = undefined

  expect(sent).toEqual(["\x15"])
})
