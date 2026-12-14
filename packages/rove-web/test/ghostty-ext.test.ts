import { expect, test } from "bun:test"
import { extendGhostty } from "../src/ghostty/ghostty-ext.ts"

async function webTerminal() {
  const { createCoreRuntime } = await import("@gespenst/core/headless")
  const asset = (name: string) => Bun.file(Bun.resolveSync(`@gespenst/core/${name}`, import.meta.dir)).arrayBuffer()
  const callbacksWasm = await WebAssembly.compile(await asset("ghostty-callbacks.wasm"))
  const runtime = await createCoreRuntime({ wasm: await asset("ghostty-vt.wasm"), callbacksWasm })
  let geometry = { cols: 80, rows: 24, cellWidth: 17, cellHeight: 37 }
  const term = runtime.createTerminal({ cols: 80, rows: 24, cellWidthPx: 17, cellHeightPx: 37 })
  const ext = await extendGhostty(runtime, term, callbacksWasm, () => geometry)
  let out = ""
  term.on("input", ({ data }) => {
    out += new TextDecoder().decode(data)
  })
  const send = (s: string) => {
    out = ""
    term.write(new TextEncoder().encode(s))
    return out
  }
  const resize = (cols: number, rows: number) => {
    out = ""
    geometry = { ...geometry, cols, rows }
    ext.resize(cols, rows, 17, 37)
    return out
  }
  return { send, resize, ext }
}

test("graphemes are one wide cell, as in Ghostty, and stay so after a full reset", async () => {
  const t = await webTerminal()
  const width = (s: string) => Number(t.send(`\r\x1b[2K${s}\x1b[6n`).match(/;(\d+)R/)?.[1]) - 1
  for (const reset of ["", "\x1bc"]) {
    t.send(reset)
    expect({
      ascii: width("abc"),
      cjk: width("中文"),
      emoji: width("👍"),
      vs16: width("☺️"),
      zwj: width("👨‍👩‍👧"),
      flag: width("🇺🇸"),
      combining: width("é"),
      skin: width("👋🏽"),
    }).toEqual({ ascii: 3, cjk: 4, emoji: 2, vs16: 2, zwj: 2, flag: 2, combining: 1, skin: 2 })
  }
})

test("pixel size queries and in-band resize reports use the cell metrics in device pixels", async () => {
  const t = await webTerminal()
  expect(t.send("\x1b[16t")).toBe("\x1b[6;37;17t")
  expect(t.send("\x1b[14t")).toBe(`\x1b[4;${24 * 37};${80 * 17}t`)
  expect(t.send("\x1b[18t")).toBe("\x1b[8;24;80t")
  expect(t.send("\x1b[?2048h")).toBe(`\x1b[48;24;80;${24 * 37};${80 * 17}t`)
  expect(t.resize(100, 30)).toBe(`\x1b[48;30;100;${30 * 37};${100 * 17}t`)
})

test("the web terminal reports 2027 set, 2031 and 2048 reset, as Ghostty does and the daemon answers for it", async () => {
  const t = await webTerminal()
  for (const [mode, value] of [
    [2027, 1],
    [2031, 2],
    [2048, 2],
  ])
    expect(t.send(`\x1b[?${mode}$p`)).toBe(`\x1b[?${mode};${value}$y`)
})

test("a theme switch reaches the program as DSR 997 only after it turns on mode 2031", async () => {
  const t = await webTerminal()
  expect(t.ext.colorSchemeReport(true)).toBeNull()
  t.send("\x1b[?2031h")
  expect(t.ext.colorSchemeReport(true)).toBe("\x1b[?997;2n")
  expect(t.ext.colorSchemeReport(false)).toBe("\x1b[?997;1n")
})
