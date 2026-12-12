import { expect, test } from "bun:test"
import { KeyModifiers } from "@gespenst/core/headless"
import { keyInputOf, keyModifiers } from "../src/ghostty/dom.ts"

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

async function bytesFor(press: Partial<KeyboardEvent>, setup = ""): Promise<string> {
  const { createCoreRuntime } = await import("@gespenst/core/headless")
  const asset = (name: string) => Bun.file(Bun.resolveSync(`@gespenst/core/${name}`, import.meta.dir)).arrayBuffer()
  const runtime = await createCoreRuntime({
    wasm: await asset("ghostty-vt.wasm"),
    callbacksWasm: await asset("ghostty-callbacks.wasm"),
  })
  const term = runtime.createTerminal({ cols: 80, rows: 24, cellWidthPx: 8, cellHeightPx: 16 })
  let out = ""
  term.on("input", ({ data }) => {
    out += new TextDecoder().decode(data)
  })
  if (setup) term.write(new TextEncoder().encode(setup))
  const e = {
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    repeat: false,
    getModifierState: () => false,
    ...press,
  }
  term.key(keyInputOf(e as KeyboardEvent))
  return out
}

const KITTY = "\x1b[>7u"
const ctrlC = { code: "KeyC", key: "c", ctrlKey: true }

test("Ctrl+C reaches the program as an interrupt whether or not it turned on the kitty keyboard protocol", async () => {
  expect(await bytesFor(ctrlC)).toBe("\x03")
  expect(await bytesFor(ctrlC, KITTY)).toBe("\x1b[99;5u")
})

test("a shifted letter stays typed text under the kitty keyboard protocol", async () => {
  expect(await bytesFor({ code: "KeyA", key: "A", shiftKey: true }, KITTY)).toBe("A")
})
