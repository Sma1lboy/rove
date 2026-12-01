import { describe, expect, it } from "vitest"
import { ATTR, type Chunk, type RGB } from "../../src/tui/panes/terminal/sgr"
import {
  overlayCursor,
  resolveInverseAttributes,
  sealRowEndAttributes,
  textPresentationRow,
} from "../../src/tui/panes/terminal/terminal-render"

const CURSOR_FG: RGB = [20, 20, 19]
const CURSOR_BG: RGB = [234, 231, 223]
const COLORS = { foreground: CURSOR_BG, background: CURSOR_FG } as const

function cursorCell(rows: readonly (readonly Chunk[])[], y: number): Chunk | undefined {
  return rows[y]?.find((c) => c.fg === CURSOR_FG && c.bg === CURSOR_BG)
}

describe("overlayCursor — cell-column aware", () => {
  it("materializes a visible cursor over Codex's dim explicit-background placeholder", () => {
    const source = [[{ text: "Ask Codex", bg: [48, 48, 47], attributes: ATTR.DIM } as Chunk]]

    const out = overlayCursor(source, { x: 0, y: 0 }, COLORS)

    expect(out[0]?.[0]).toEqual({ text: "A", fg: [48, 48, 47], bg: CURSOR_BG, attributes: ATTR.DIM })
    expect(source[0]?.[0]).toEqual({ text: "Ask Codex", bg: [48, 48, 47], attributes: ATTR.DIM })
  })

  it("lands on the right char when the row has wide (CJK) glyphs", () => {
    const rows = [[{ text: "你好x" } as Chunk]]
    expect(cursorCell(overlayCursor(rows, { x: 0, y: 0 }, COLORS), 0)?.text).toBe("你")
    expect(cursorCell(overlayCursor(rows, { x: 2, y: 0 }, COLORS), 0)?.text).toBe("好")
    expect(cursorCell(overlayCursor(rows, { x: 4, y: 0 }, COLORS), 0)?.text).toBe("x")
  })

  it("a wide char's trailing cell resolves to the char itself", () => {
    const rows = [[{ text: "你好" } as Chunk]]
    expect(cursorCell(overlayCursor(rows, { x: 1, y: 0 }, COLORS), 0)?.text).toBe("你")
    expect(cursorCell(overlayCursor(rows, { x: 3, y: 0 }, COLORS), 0)?.text).toBe("好")
  })

  it("keeps the ascii fast path exact and splits the chunk around the cursor", () => {
    const rows = [[{ text: "abc" } as Chunk]]
    const out = overlayCursor(rows, { x: 1, y: 0 }, COLORS)[0]
    expect(out.map((c) => c.text)).toEqual(["a", "b", "c"])
    expect(cursorCell([out], 0)?.text).toBe("b")
  })

  it("counts a zero-width combining mark as part of its base char's cell", () => {
    const rows = [[{ text: "e\u0301x" } as Chunk]]
    expect(cursorCell(overlayCursor(rows, { x: 0, y: 0 }, COLORS), 0)?.text).toBe("e")
    expect(cursorCell(overlayCursor(rows, { x: 1, y: 0 }, COLORS), 0)?.text).toBe("x")
  })

  it("treats an emoji variation selector as zero-width", () => {
    const rows = [[{ text: "❤️x" } as Chunk]]
    expect(cursorCell(overlayCursor(rows, { x: 1, y: 0 }, COLORS), 0)?.text).toBe("x")
  })

  it("gives a control byte zero cells WITHOUT a one-cell floor re-widening it", () => {
    const rows = [[{ text: "a\x07e\u0301" } as Chunk]]
    expect(cursorCell(overlayCursor(rows, { x: 0, y: 0 }, COLORS), 0)?.text).toBe("a")
    expect(cursorCell(overlayCursor(rows, { x: 1, y: 0 }, COLORS), 0)?.text).toBe("e")
  })

  it("past-the-end cursor (blank cell) appends an explicit cursor space", () => {
    const rows = [[{ text: "你" } as Chunk]]
    const out = overlayCursor(rows, { x: 2, y: 0 }, COLORS)[0]
    expect(out.at(-1)).toEqual({ text: " ", fg: CURSOR_FG, bg: CURSOR_BG })
  })

  it("only overlays the cursor's row", () => {
    const rows = [[{ text: "你" } as Chunk], [{ text: "好" } as Chunk]]
    const out = overlayCursor(rows, { x: 0, y: 1 }, COLORS)
    expect(cursorCell(out, 0)).toBeUndefined()
    expect(cursorCell(out, 1)?.text).toBe("好")
  })

  it("cursor beyond the rendered tail pads to the REAL column (typed spaces)", () => {
    const rows = [[{ text: "ab" } as Chunk]]
    const out = overlayCursor(rows, { x: 4, y: 0 }, COLORS)[0]
    expect(out.map((c) => c.text).join("")).toBe("ab   ")
    expect(out.at(-1)).toEqual({ text: " ", fg: CURSOR_FG, bg: CURSOR_BG })
  })
})

describe("resolveInverseAttributes", () => {
  const FG: RGB = [230, 225, 210]
  const BG: RGB = [20, 20, 20]

  it("resolves default-color inverse to swapped theme colors and strips the bit", () => {
    const rows = [[{ text: "CD", attributes: ATTR.INVERSE } as Chunk]]

    expect(resolveInverseAttributes(rows, FG, BG)).toEqual([[{ text: "CD", fg: BG, bg: FG }]])
  })

  it("swaps explicit colors and preserves other attribute bits", () => {
    const fg: RGB = [1, 2, 3]
    const bg: RGB = [4, 5, 6]
    const rows = [[{ text: "styled", fg, bg, attributes: ATTR.INVERSE | ATTR.BOLD } as Chunk]]

    expect(resolveInverseAttributes(rows, FG, BG)).toEqual([
      [{ text: "styled", fg: bg, bg: fg, attributes: ATTR.BOLD }],
    ])
  })

  it("reuses non-inverse chunks and untouched rows by reference", () => {
    const plain = { text: "plain", attributes: ATTR.UNDERLINE } as Chunk
    const inverse = { text: "inverse", attributes: ATTR.INVERSE } as Chunk
    const untouchedRow = [plain]
    const changedRow = [plain, inverse]
    const rows = [untouchedRow, changedRow]

    const out = resolveInverseAttributes(rows, FG, BG)

    expect(out[0]).toBe(untouchedRow)
    expect(out[0]?.[0]).toBe(plain)
    expect(out[1]).not.toBe(changedRow)
    expect(out[1]?.[0]).toBe(plain)
  })
})

describe("sealRowEndAttributes — opentui row-end attribute leak workaround", () => {
  const FG: RGB = [255, 255, 255]
  const BG: RGB = [0, 0, 0]

  it("clears attributes on the last cell of a full-width row", () => {
    const rows = [[{ text: "ab" } as Chunk, { text: "cde", attributes: ATTR.UNDERLINE } as Chunk]]
    const out = sealRowEndAttributes(rows, 5, FG, BG)[0] as readonly Chunk[]
    expect(out.map((c) => c.text).join("")).toBe("abcde")
    expect(out.at(-2)?.attributes).toBe(ATTR.UNDERLINE)
    expect(out.at(-1)?.attributes ?? 0).toBe(0)
  })

  it("replays INVERSE as swapped colors so a last-column cursor stays visible", () => {
    const rows = [[{ text: "abcd" } as Chunk, { text: "e", attributes: ATTR.INVERSE } as Chunk]]
    const out = sealRowEndAttributes(rows, 5, FG, BG)[0] as readonly Chunk[]
    const sealed = out.at(-1) as Chunk
    expect(sealed.attributes ?? 0).toBe(0)
    expect(sealed.fg).toEqual(BG)
    expect(sealed.bg).toEqual(FG)
  })

  it("leaves short rows untouched — their run is followed by a normal reset", () => {
    const rows = [[{ text: "ab", attributes: ATTR.UNDERLINE } as Chunk]]
    expect(sealRowEndAttributes(rows, 40, FG, BG)[0]).toBe(rows[0])
  })

  it("counts wide glyphs by CELL width when deciding a row is full", () => {
    const rows = [[{ text: "你好", attributes: ATTR.UNDERLINE } as Chunk]]
    const out = sealRowEndAttributes(rows, 4, FG, BG)[0] as readonly Chunk[]
    expect(out.map((c) => c.text).join("")).toBe("你好")
    expect(out.at(-1)?.attributes ?? 0).toBe(0)
    expect(sealRowEndAttributes(rows, 10, FG, BG)[0]).toBe(rows[0])
  })

  it("finds the last visible cell past a zero-width combining mark", () => {
    const rows = [[{ text: "a\u0301bc", attributes: ATTR.UNDERLINE } as Chunk]]
    const out = sealRowEndAttributes(rows, 3, FG, BG)[0] as readonly Chunk[]
    expect(out.map((c) => c.text).join("")).toBe("a\u0301bc")
    const sealed = out.find((c) => c.text === "c") as Chunk
    expect(sealed.attributes ?? 0).toBe(0)
    expect(out.find((c) => c.text === "a\u0301b")?.attributes).toBe(ATTR.UNDERLINE)
  })

  it("seals the last VISIBLE cell when the row is wider than the pane", () => {
    const rows = [
      [{ text: "ab" } as Chunk, { text: "cdef", attributes: ATTR.UNDERLINE } as Chunk, { text: " tail" } as Chunk],
    ]
    const out = sealRowEndAttributes(rows, 5, FG, BG)[0] as readonly Chunk[]
    expect(out.map((c) => c.text).join("")).toBe("abcdef tail")
    const sealed = out.find((c) => c.text === "e") as Chunk
    expect(sealed.attributes ?? 0).toBe(0)
    expect(sealed.fg).toEqual(FG)
    expect(out.find((c) => c.text === "cd")?.attributes).toBe(ATTR.UNDERLINE)
    expect(out.find((c) => c.text === "f")?.attributes).toBe(ATTR.UNDERLINE)
  })

  it("seals a wide glyph that straddles the last visible column", () => {
    const rows = [[{ text: "a" } as Chunk, { text: "你好", attributes: ATTR.UNDERLINE } as Chunk]]
    const out = sealRowEndAttributes(rows, 4, FG, BG)[0] as readonly Chunk[]
    expect(out.map((c) => c.text).join("")).toBe("a你好")
    expect(out.find((c) => c.text === "好")?.attributes ?? 0).toBe(0)
    expect(out.find((c) => c.text === "你")?.attributes).toBe(ATTR.UNDERLINE)
  })

  it("is a no-op for unstyled rows", () => {
    const rows = [[{ text: "abcde" } as Chunk]]
    expect(sealRowEndAttributes(rows, 5, FG, BG)[0]).toBe(rows[0])
  })
})

describe("textPresentationRow", () => {
  const row: Chunk[] = [{ text: "⏸ plan mode on", fg: [1, 2, 3] }, { text: " (shift+tab)" }]

  it("swaps claude's emoji-prone mode glyph off macOS, keeping style and width", () => {
    expect(textPresentationRow(row, "win32")).toEqual([
      { text: "‖ plan mode on", fg: [1, 2, 3] },
      { text: " (shift+tab)" },
    ])
  })

  it("leaves macOS rows untouched", () => {
    expect(textPresentationRow(row, "darwin")).toBe(row)
  })
})
