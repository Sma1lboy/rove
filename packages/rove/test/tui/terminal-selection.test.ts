import { displayWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import { Terminal } from "@xterm/headless"
import { describe, expect, it } from "vitest"
import { ATTR, type Chunk } from "../../src/tui/panes/terminal/sgr"
import {
  type CellPoint,
  EMPTY_SHADOW,
  type SelectionRange,
  type SelectionShiftState,
  clampRowToShadow,
  extractSelection,
  extractShadowedSelection,
  followContentShift,
  followWindowShift,
  orderRange,
  overlaySelection,
  pointerCell,
  rowSpan,
  shiftShadow,
  snapshotShift,
} from "../../src/tui/panes/terminal/terminal-selection"

const row = (text: string): readonly Chunk[] => [{ text }]

const ROWS = [row("alpha bravo   "), row("charlie delta "), row("echo          ")]

describe("terminal grid selection", () => {
  it("orderRange normalizes an upward/backward drag into reading order", () => {
    const r = orderRange({ anchor: { row: 2, col: 3 }, head: { row: 0, col: 5 } })
    expect(r.start).toEqual({ row: 0, col: 5 })
    expect(r.end).toEqual({ row: 2, col: 3 })
    const same = orderRange({ anchor: { row: 1, col: 7 }, head: { row: 1, col: 2 } })
    expect(same.start.col).toBe(2)
  })

  it("rowSpan follows linear semantics: first row from startCol, middle whole, last to endCol", () => {
    const range = { anchor: { row: 0, col: 6 }, head: { row: 2, col: 1 } }
    expect(rowSpan(range, 0, 14)).toEqual([6, 14])
    expect(rowSpan(range, 1, 14)).toEqual([0, 14])
    expect(rowSpan(range, 2, 14)).toEqual([0, 2])
    expect(rowSpan(range, 3, 14)).toBeNull()
  })

  it("extractSelection slices by span and trims each line's padding", () => {
    const range = { anchor: { row: 0, col: 6 }, head: { row: 2, col: 1 } }
    expect(extractSelection(ROWS, range)).toBe("bravo\ncharlie delta\nec")
    expect(extractSelection(ROWS, { anchor: { row: 1, col: 6 }, head: { row: 1, col: 0 } })).toBe("charlie")
  })

  it.each(["│", "┃", "║", "╎", "┆", "┊"])(
    "copies framed paragraphs without the aligned right wall (%s) or its padding",
    (wall) => {
      const source = [row(`│ 你好     ${wall}`), row(`│ deploy   ${wall}`), row(`│ safely   ${wall}`)]
      const range = { anchor: { row: 0, col: 2 }, head: { row: 2, col: 7 } }
      expect(extractSelection(source, range)).toBe("你好\n│ deploy\n│ safely")
    },
  )

  it("keeps a lone wall glyph in ordinary text", () => {
    const source = [row("first   │"), row("ordinary"), row("last")]
    expect(extractSelection(source, { anchor: { row: 0, col: 0 }, head: { row: 2, col: 3 } })).toBe(
      "first   │\nordinary\nlast",
    )
    expect(extractSelection(source, { anchor: { row: 0, col: 0 }, head: { row: 1, col: 7 } })).toBe(
      "first   │\nordinary",
    )
  })

  it("preserves literal walls when the emulator soft-wraps ordinary text", async () => {
    const terminal = new Terminal({ cols: 4, rows: 3, allowProposedApi: true })
    try {
      await new Promise<void>((resolve) => terminal.write("abc│def│\r\nghi", resolve))
      const buffer = Array.from({ length: 3 }, (_, index) => terminal.buffer.active.getLine(index))
      const source = buffer.map((line) => row(line?.translateToString(true) ?? ""))
      const wrapped = buffer.map((line) => line?.isWrapped ?? false)
      const range = { anchor: { row: 0, col: 0 }, head: { row: 2, col: 2 } }
      expect(extractSelection(source, range, wrapped)).toBe("abc│def│\nghi")
    } finally {
      terminal.dispose()
    }
  })

  it("keeps the empty first line when a multi-row drag anchors past a short row's text", () => {
    const rows = [row("ab"), row("cdef")]
    const range = { anchor: { row: 0, col: 5 }, head: { row: 1, col: 2 } }
    expect(extractSelection(rows, range)).toBe("\ncde")
    const painted = overlaySelection(rows, range, 0, 8)[0].filter((c) => ((c.attributes ?? 0) & ATTR.INVERSE) !== 0)
    expect(painted.length).toBeGreaterThan(0)
  })

  it("preserves an interior blank line across a multi-row selection", () => {
    const rows = [row("first"), row(""), row("third")]
    const range = { anchor: { row: 0, col: 0 }, head: { row: 2, col: 4 } }
    expect(extractSelection(rows, range)).toBe("first\n\nthird")
  })

  it("overlaySelection inverses exactly the selected cells of visible rows", () => {
    const range = { anchor: { row: 1, col: 8 }, head: { row: 1, col: 12 } }
    const out = overlaySelection([ROWS[1]], range, 1, 14)
    const chunks = out[0]
    expect(chunks.map((c) => c.text).join("")).toBe("charlie delta ")
    const inverse = chunks.filter((c) => ((c.attributes ?? 0) & ATTR.INVERSE) !== 0)
    expect(inverse.map((c) => c.text).join("")).toBe("delta")
    expect(overlaySelection([ROWS[0]], range, 0, 14)[0]).toBe(ROWS[0])
  })

  it("toggles inverse off when selected content is already reverse-video", () => {
    const source = [[{ text: "plain" } as Chunk, { text: "reverse", attributes: ATTR.INVERSE | ATTR.BOLD } as Chunk]]
    const range = { anchor: { row: 0, col: 0 }, head: { row: 0, col: 11 } }

    const out = overlaySelection(source, range, 0, 12)[0]

    expect((out[0]?.attributes ?? 0) & ATTR.INVERSE).toBe(ATTR.INVERSE)
    expect((out[1]?.attributes ?? 0) & ATTR.INVERSE).toBe(0)
    expect((out[1]?.attributes ?? 0) & ATTR.BOLD).toBe(ATTR.BOLD)
  })

  it("overlaySelection paints highlight over unpainted padding cells", () => {
    const short = [row("ab")]
    const range = { anchor: { row: 0, col: 0 }, head: { row: 0, col: 5 } }
    const out = overlaySelection(short, range, 0, 10)
    expect(out[0].map((c) => c.text).join("")).toBe("ab    ")
  })

  it("overlaySelection lands the padding highlight on the selected cells when the span starts past the text", () => {
    const short = [row("ab")]
    const range = { anchor: { row: 0, col: 5 }, head: { row: 0, col: 7 } }
    const out = overlaySelection(short, range, 0, 10)[0]
    expect(out.map((c) => c.text).join("")).toBe("ab      ")
    expect(displayWidth(out.map((c) => c.text).join(""))).toBe(8)
    const plain = out
      .filter((c) => ((c.attributes ?? 0) & ATTR.INVERSE) === 0)
      .map((c) => c.text)
      .join("")
    const inverse = out
      .filter((c) => ((c.attributes ?? 0) & ATTR.INVERSE) !== 0)
      .map((c) => c.text)
      .join("")
    expect(plain).toBe("ab   ")
    expect(inverse).toBe("   ")
  })

  it("extracts a CJK range by terminal cells in either drag direction", () => {
    const cjk = [row("唯一需要区分的是：")]
    const forward = { anchor: { row: 0, col: 4 }, head: { row: 0, col: 9 } }
    const backward = { anchor: forward.head, head: forward.anchor }

    expect(extractSelection(cjk, forward)).toBe("需要区")
    expect(extractSelection(cjk, backward)).toBe("需要区")
  })

  it("highlights whole wide glyphs without over-padding the row", () => {
    const cjk = [row("你a")]
    const range = { anchor: { row: 0, col: 0 }, head: { row: 0, col: 4 } }
    const out = overlaySelection(cjk, range, 0, 5)[0]
    const painted = out.filter((c) => ((c.attributes ?? 0) & ATTR.INVERSE) !== 0)

    expect(painted.map((c) => c.text).join("")).toBe("你a  ")
    expect(displayWidth(out.map((c) => c.text).join(""))).toBe(5)
  })

  it("selects a whole wide glyph when the range hits its trailing cell", () => {
    const cjk = [row("你a")]
    const range = { anchor: { row: 0, col: 1 }, head: { row: 0, col: 1 } }

    const out = overlaySelection(cjk, range, 0, 3)[0]
    const painted = out.filter((c) => ((c.attributes ?? 0) & ATTR.INVERSE) !== 0)
    expect(painted.map((c) => c.text).join("")).toBe("你")
  })

  it("keeps emoji cell coordinates aligned across styled chunks", () => {
    const styled: readonly (readonly Chunk[])[] = [[{ text: "🚀", fg: [1, 2, 3] }, { text: "go" }]]
    const range = { anchor: { row: 0, col: 2 }, head: { row: 0, col: 2 } }

    expect(extractSelection(styled, range)).toBe("g")
    const out = overlaySelection(styled, range, 0, 4)[0]
    const painted = out.filter((c) => ((c.attributes ?? 0) & ATTR.INVERSE) !== 0)
    expect(painted.map((c) => c.text).join("")).toBe("g")
  })

  it("keeps zero-width marks attached before, inside, and after a selection", () => {
    const decomposed = "a\u0301b\u0301c\u0301"
    const rows = [row(decomposed)]
    const range = { anchor: { row: 0, col: 1 }, head: { row: 0, col: 1 } }

    expect(displayWidth(decomposed)).toBe(3)
    expect(extractSelection(rows, range)).toBe("b\u0301")
    const out = overlaySelection(rows, range, 0, 3)[0]
    expect(out.map((c) => c.text).join("")).toBe(decomposed)
    const painted = out.filter((c) => ((c.attributes ?? 0) & ATTR.INVERSE) !== 0)
    expect(painted.map((c) => c.text).join("")).toBe("b\u0301")
  })
})

describe("pointerCell", () => {
  const grid = { cols: 80, rows: 10 }
  const at = (col: number, row: number, start = 40) => pointerCell(col, row, grid, start, 200)

  it("maps a pointer inside the pane to its absolute row, with no pull", () => {
    expect(at(5, 3)).toEqual({ cell: { row: 43, col: 5 }, edgePull: 0 })
    expect(at(0, 1).edgePull).toBe(0)
    expect(at(0, 8).edgePull).toBe(0)
  })

  it("pulls from the edge ROW, not only from beyond it", () => {
    expect(at(2, 0)).toEqual({ cell: { row: 40, col: 2 }, edgePull: -1 })
    expect(at(2, 9)).toEqual({ cell: { row: 49, col: 2 }, edgePull: 1 })
  })

  it("pulls harder the further past the edge the pointer sits", () => {
    expect(at(2, -1)).toEqual({ cell: { row: 39, col: 2 }, edgePull: -2 })
    expect(at(2, -7).edgePull).toBe(-8)
    expect(at(2, 14).edgePull).toBe(6)
  })

  it("clamps the cell to the snapshot and the grid width", () => {
    expect(at(999, 2).cell.col).toBe(79)
    expect(at(-4, 2).cell.col).toBe(0)
    expect(at(0, -100, 40).cell.row).toBe(0)
    expect(at(0, 500, 190).cell.row).toBe(199)
    expect(pointerCell(0, 0, grid, 0, 0).cell.row).toBe(0)
  })
})

describe("alt-screen drag scrolling (shadow buffer)", () => {
  const doc = Array.from({ length: 20 }, (_, i) => `line-${String(i + 1).padStart(2, "0")}`)
  const screen = (top: number): (readonly Chunk[])[] => doc.slice(top, top + 5).map(row)

  it("snapshotShift measures the content displacement, not the wheel ticks", () => {
    expect(snapshotShift(screen(15), screen(13))).toBe(2)
    expect(snapshotShift(screen(11), screen(14))).toBe(-3)
    expect(snapshotShift(screen(10), screen(10))).toBe(0)
  })

  it("snapshotShift stays at 0 for a repaint no shift explains", () => {
    const other = ["alpha", "bravo", "charlie", "delta", "echo"].map(row)
    expect(snapshotShift(screen(0), other)).toBe(0)
    const blank = ["", "", "", "", ""].map(row)
    expect(snapshotShift(blank, blank)).toBe(0)
    const spinner = [...screen(5).slice(0, 4), row("busy ⠧")]
    const spinner2 = [...screen(5).slice(0, 4), row("busy ⠇")]
    expect(snapshotShift(spinner, spinner2)).toBe(0)
  })

  it("banks scrolled-off rows and extracts the full drag, off-screen rows included", () => {
    let shadow = EMPTY_SHADOW
    let anchor = { row: 3, col: 10 }
    let visible = screen(15)
    const scrollTo = (top: number) => {
      const next = screen(top)
      const shift = snapshotShift(visible, next)
      expect(shift).toBe(2)
      shadow = shiftShadow(shadow, visible, shift)
      anchor = { row: clampRowToShadow(anchor.row + shift, next.length, shadow), col: anchor.col }
      visible = next
    }
    scrollTo(13)
    scrollTo(11)
    expect(anchor.row).toBe(7)
    expect(shadow.below.length).toBe(4)
    const range = { anchor, head: { row: 0, col: 0 } }
    expect(extractShadowedSelection(visible, shadow, range)).toBe(doc.slice(11, 19).join("\n"))
    const painted = overlaySelection(visible, range, 0, 10)
    expect(painted.filter((paintedRow, i) => paintedRow === visible[i])).toEqual([])
  })

  it("drops re-revealed rows on a reversed drag instead of extracting them twice", () => {
    let shadow = shiftShadow(EMPTY_SHADOW, screen(15), 2)
    shadow = shiftShadow(shadow, screen(13), 2)
    expect(shadow.below.map((r) => r[0]?.text)).toEqual(doc.slice(16, 20))
    shadow = shiftShadow(shadow, screen(11), -3)
    expect(shadow.above.map((r) => r[0]?.text)).toEqual(doc.slice(11, 14))
    expect(shadow.below.map((r) => r[0]?.text)).toEqual([doc[19]])
    const range = { anchor: { row: -3, col: 0 }, head: { row: 5, col: 10 } }
    expect(extractShadowedSelection(screen(14), shadow, range)).toBe(doc.slice(11, 20).join("\n"))
  })

  it("keeps a RELEASED selection glued to its content while the app scrolls", () => {
    let state: SelectionShiftState = { anchor: { row: 1, col: 0 }, head: { row: 3, col: 7 }, shadow: EMPTY_SHADOW }
    let visible = screen(15)
    const scrollTo = (top: number) => {
      const next = screen(top)
      state = followContentShift(state, visible, next, false)
      visible = next
    }
    scrollTo(13)
    scrollTo(11)
    expect(state.anchor).toEqual({ row: 5, col: 0 })
    expect(state.head).toEqual({ row: 7, col: 7 })
    const range: SelectionRange = { anchor: state.anchor as CellPoint, head: state.head as CellPoint }
    expect(extractShadowedSelection(visible, state.shadow, range)).toBe(doc.slice(16, 19).join("\n"))
  })

  it("moves only the anchor while the drag is still live", () => {
    const state: SelectionShiftState = {
      anchor: { row: 1, col: 0 },
      head: { row: 3, col: 7 },
      shadow: EMPTY_SHADOW,
    }
    const rolled = followContentShift(state, screen(15), screen(13), true)
    expect(rolled.anchor).toEqual({ row: 3, col: 0 })
    expect(rolled.head).toBe(state.head)
  })

  it("leaves the state alone when nothing is selected or nothing moved", () => {
    const empty: SelectionShiftState = { anchor: null, head: null, shadow: EMPTY_SHADOW }
    expect(followContentShift(empty, screen(15), screen(13), false)).toBe(empty)
    const held: SelectionShiftState = { anchor: { row: 1, col: 0 }, head: { row: 3, col: 7 }, shadow: EMPTY_SHADOW }
    expect(followContentShift(held, screen(15), screen(15), false)).toBe(held)
  })

  it("caps the shadow and clamps the anchor to what it can still address", () => {
    let shadow = shiftShadow(EMPTY_SHADOW, screen(15), 2, 3)
    shadow = shiftShadow(shadow, screen(13), 2, 3)
    expect(shadow.below.map((r) => r[0]?.text)).toEqual(doc.slice(16, 19))
    expect(clampRowToShadow(8, 5, shadow)).toBe(7)
    expect(clampRowToShadow(-9, 5, shadow)).toBe(0)
  })
})

describe("bounded-scrollback trimming (snapshot window)", () => {
  const buffer = (from: number, count: number): readonly (readonly Chunk[])[] =>
    Array.from({ length: count }, (_, i) => row(`line-${from + i}`))

  const held = (state: SelectionShiftState): SelectionRange => ({
    anchor: state.anchor as CellPoint,
    head: state.head as CellPoint,
  })

  it("keeps a released selection on the SAME CONTENT after the snapshot is trimmed from the front", () => {
    const before = buffer(100, 10)
    const state: SelectionShiftState = {
      anchor: { row: 3, col: 0 },
      head: { row: 4, col: 7 },
      shadow: EMPTY_SHADOW,
    }
    expect(extractSelection(before, held(state))).toBe("line-103\nline-104")

    const after = buffer(103, 10)
    const rolled = followWindowShift(state, { epoch: 1, startLine: 0 }, { epoch: 1, startLine: 3 }, after.length, false)
    expect(rolled).not.toBeNull()
    expect(extractSelection(after, held(rolled as SelectionShiftState))).toBe("line-103\nline-104")
    expect((rolled as SelectionShiftState).anchor).toEqual({ row: 0, col: 0 })
  })

  it("leaves the head on the pointer during a live drag, and clamps endpoints trimmed away", () => {
    const state: SelectionShiftState = {
      anchor: { row: 1, col: 0 },
      head: { row: 6, col: 3 },
      shadow: EMPTY_SHADOW,
    }
    const dragging = followWindowShift(state, { epoch: 1, startLine: 0 }, { epoch: 1, startLine: 4 }, 10, true)
    expect(dragging?.anchor).toEqual({ row: 0, col: 0 })
    expect(dragging?.head).toBe(state.head)
  })

  it("returns the input by reference when the window did not move, and null across an epoch reset", () => {
    const state: SelectionShiftState = { anchor: { row: 2, col: 0 }, head: { row: 2, col: 4 }, shadow: EMPTY_SHADOW }
    expect(followWindowShift(state, { epoch: 1, startLine: 7 }, { epoch: 1, startLine: 7 }, 10, false)).toBe(state)
    expect(followWindowShift(state, null, null, 10, false)).toBe(state)
    expect(followWindowShift(state, { epoch: 1, startLine: 7 }, { epoch: 2, startLine: 0 }, 10, false)).toBeNull()
  })
})
