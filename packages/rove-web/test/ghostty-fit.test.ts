import { describe, expect, test } from "bun:test"
import { fitTerminalLayout } from "../src/ghostty/measure.ts"

const font = {
  fontFamily: "monospace",
  fontSizePx: 14,
  lineHeight: 1.2,
  fontWeight: 400,
  fontWeightBold: "bold",
  letterSpacingPx: 0,
}

function root(width: number, height: number): HTMLElement {
  const ownerDocument = { body: null, createElement: () => ({ getContext: () => null }) }
  return { ownerDocument, getBoundingClientRect: () => ({ width, height }) } as unknown as HTMLElement
}

describe("ghostty fit", () => {
  test("a terminal with no layout box keeps its size instead of falling back to 80x24", () => {
    expect(fitTerminalLayout(root(0, 0), font)).toBeNull()
  })

  test("a laid-out terminal fills its box", () => {
    const layout = fitTerminalLayout(root(1040, 420), font)
    expect(layout?.cols).toBe(130)
    expect(layout?.rows).toBe(20)
  })
})
