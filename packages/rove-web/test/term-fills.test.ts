import { expect, test } from "bun:test"
import { contrast } from "../src/settings/prefs-theme.ts"
import { engineFills, terminalFills } from "../src/terminal/xterm/term-fills.ts"
import { extendedAnsi } from "../src/terminal/xterm/term-palette.ts"

const bytes = (s: string) => new TextEncoder().encode(s)
const text = (b: Uint8Array) => new TextDecoder().decode(b)

test("a light session's prompt and composer follow the viewer's palette across replay and live output", () => {
  const paint = terminalFills("codex")
  const input = bytes("\x1b[1;48;2;245;244;240m用户\x1b[0m\x1b[48;2;240;239;235m输入")
  for (let i = 0; i <= input.length; i++) {
    const out = Buffer.concat([paint(input.slice(0, i), true), paint(input.slice(i))]).toString()
    expect(out).toBe("\x1b[1;48;5;233m用户\x1b[0m\x1b[48;5;234m输入")
  }
  for (const [bg, fg] of [
    ["#141413", "#eae7df"],
    ["#faf9f5", "#1a1917"],
  ]) {
    const palette = extendedAnsi(bg, fg)!
    for (const index of [233, 234]) expect(contrast(fg, palette[index - 16])).toBeGreaterThan(7)
  }
})

test("reset discards incomplete styles and leaves other colours and shell bytes intact", () => {
  const paint = terminalFills("codex")
  paint(bytes("\x1b[48;2;245"))
  const raw = bytes("\x1b[38;2;245;244;240m字\x1b[48;2;10;50;90m\x1b[0m")
  expect(paint(raw, true)).toEqual(raw)
  const shell = bytes("\x1b[48;2;245;244;240m")
  expect(terminalFills(undefined)(shell)).toBe(shell)
  expect(text(paint(bytes("\x1b[48;2;57;57;56m")))).toBe("\x1b[48;5;233m")
  expect(text(paint(bytes("\x1b[48;2;48;48;47m")))).toBe("\x1b[48;5;234m")
})

test("a terminal takes up Codex's fills when its engine becomes known, and asks for its output again", () => {
  const fills = engineFills(undefined)
  const prompt = bytes("\x1b[48;2;245;244;240m")
  expect(fills.follow("claude")).toBe(false)
  expect(fills.paint(prompt)).toBe(prompt)
  expect(fills.follow("codex")).toBe(true)
  expect(text(fills.paint(prompt, true))).toBe("\x1b[48;5;233m")
  expect(fills.follow("codex")).toBe(false)
  expect(fills.follow(undefined)).toBe(true)
  expect(fills.paint(prompt, true)).toBe(prompt)
})
