import { describe, expect, it } from "vitest"
import { xtermLineMatchesChunks, xtermLineToChunks } from "../../src/tui/panes/terminal/xterm-chunks"

function cell(chars: string) {
  return {
    getChars: () => chars,
    getWidth: () => 1,
    isFgDefault: () => true,
    isBgDefault: () => true,
    isFgPalette: () => false,
    isBgPalette: () => false,
    isFgRGB: () => false,
    isBgRGB: () => false,
    getFgColorMode: () => 0,
    getBgColorMode: () => 0,
    getFgColor: () => 0,
    getBgColor: () => 0,
    isAttributeDefault: () => true,
    isBold: () => false,
    isDim: () => false,
    isItalic: () => false,
    isUnderline: () => false,
    isBlink: () => false,
    isInverse: () => false,
    isInvisible: () => false,
    isStrikethrough: () => false,
  }
}

function line(text: string, length = 40) {
  return {
    length,
    getCell: (index: number) => cell(index < text.length ? (text[index] as string) : ""),
  }
}

function styledCell(chars: string) {
  return {
    ...cell(chars),
    isFgDefault: () => false,
    isFgRGB: () => true,
    getFgColorMode: () => 3 << 24,
    getFgColor: () => 0xff8800,
    isAttributeDefault: () => false,
    isBold: () => true,
  }
}

function solidBlockCell(chars: string) {
  return {
    ...cell(chars),
    isFgDefault: () => false,
    isBgDefault: () => false,
    isFgRGB: () => true,
    isBgRGB: () => true,
    getFgColorMode: () => 3 << 24,
    getBgColorMode: () => 3 << 24,
    getFgColor: () => 0x336699,
    getBgColor: () => 0x336699,
  }
}

describe("xtermLineToChunks — minLast keeps the cursor's blank tail", () => {
  it("trims trailing blanks without minLast", () => {
    expect(
      xtermLineToChunks(line("ab  "))
        .map((c) => c.text)
        .join(""),
    ).toBe("ab")
  })

  it("minLast survives the visible-cell scan (typed-space cursor tail)", () => {
    expect(
      xtermLineToChunks(line("ab  "), 3)
        .map((c) => c.text)
        .join(""),
    ).toBe("ab  ")
  })

  it("collapses an all-blank line to no chunks", () => {
    expect(xtermLineToChunks(line(" ".repeat(80), 80))).toEqual([])
  })

  it("never shrinks a row that already extends past minLast", () => {
    expect(
      xtermLineToChunks(line("hello world", 80), 4)
        .map((c) => c.text)
        .join(""),
    ).toBe("hello world")
  })

  it("minLast is clamped to the line length", () => {
    expect(
      xtermLineToChunks(line("ab", 3), 99)
        .map((c) => c.text)
        .join(""),
    ).toBe("ab ")
  })
})

describe("xtermLineMatchesChunks — allocation-free semantic check", () => {
  it("matches the converter across text, cursor padding, and styles", () => {
    const plain = line("ab  ")
    expect(xtermLineMatchesChunks(plain, xtermLineToChunks(plain))).toBe(true)
    expect(xtermLineMatchesChunks(plain, xtermLineToChunks(plain, 3), 3)).toBe(true)
    expect(xtermLineMatchesChunks(plain, xtermLineToChunks(plain), 3)).toBe(false)

    const cells = [styledCell("A"), styledCell("B"), cell(" "), styledCell("C")]
    const styled = {
      length: cells.length,
      getCell: (index: number) => cells[index],
    }
    const chunks = xtermLineToChunks(styled)
    expect(xtermLineMatchesChunks(styled, chunks)).toBe(true)
    expect(xtermLineMatchesChunks(line("AB C", 4), chunks)).toBe(false)
  })
})

function mixedModeBlockCell(chars: string) {
  return {
    ...cell(chars),
    isFgDefault: () => false,
    isBgDefault: () => false,
    isFgPalette: () => true,
    isBgRGB: () => true,
    getFgColorMode: () => 1 << 24,
    getBgColorMode: () => 3 << 24,
    getFgColor: () => 231,
    getBgColor: () => 0xffffff,
  }
}

describe("builder ↔ matcher lockstep (the perpetual-re-render class)", () => {
  const cases: Record<string, ReturnType<typeof cell>[]> = {
    plain: [cell("a"), cell("b"), cell(" ")],
    styled: [styledCell("A"), cell(" "), styledCell("C")],
    "solid block, same truecolor fg/bg": [solidBlockCell("▀"), solidBlockCell("▀")],
    "solid block, palette fg vs truecolor bg (same pixel)": [mixedModeBlockCell("█"), mixedModeBlockCell("▄")],
    "solid block next to text": [mixedModeBlockCell("▀"), styledCell("x"), cell("y")],
    "block glyph with DIFFERENT fg/bg (must stay a glyph)": [styledCell("█")],
    "default-styled block (terminal's own colors — a glyph, not a fill)": [cell("█")],
  }

  const selfMatchRows = Object.entries(cases).flatMap(([name, cells]) =>
    [-1, 0, cells.length - 1, 99].map((minLast) => [name, minLast, cells] as const),
  )

  it.each(selfMatchRows)("self-matches: %s (minLast=%i)", (_name, minLast, cells) => {
    const subject = { length: cells.length, getCell: (index: number) => cells[index] }
    expect(xtermLineMatchesChunks(subject, xtermLineToChunks(subject, minLast), minLast)).toBe(true)
  })

  it("still substitutes the fill (the zebra fix) whichever color mode declared it", () => {
    const textOf = (cells: ReturnType<typeof cell>[]) =>
      xtermLineToChunks({ length: cells.length, getCell: (index: number) => cells[index] })
        .map((c) => c.text)
        .join("")
    expect(textOf([mixedModeBlockCell("█")])).toBe(" ")
    expect(textOf([styledCell("█")])).toBe("█")
    expect(textOf([cell("█")])).toBe("█")
  })
})

describe("xtermLineToChunks — scratch cell reuse", () => {
  function countingLine(text: string, length = 180) {
    let construct = 0
    let getChars = 0
    const dataAt = (index: number) => {
      const c = cell(index < text.length ? (text[index] as string) : "")
      const origGetChars = c.getChars
      c.getChars = () => {
        getChars++
        return origGetChars()
      }
      return c
    }
    return {
      counts: () => ({ construct, getChars }),
      line: {
        length,
        getCell(index: number, scratch?: ReturnType<typeof cell>) {
          if (scratch) {
            Object.assign(scratch, dataAt(index))
            return scratch
          }
          construct++
          return dataAt(index)
        },
      },
    }
  }

  it("allocates zero fresh cells per line and reads getChars unchanged", () => {
    xtermLineToChunks(countingLine("warmup").line)

    const first = countingLine("hello world")
    xtermLineToChunks(first.line)
    const a = first.counts()
    expect(a.construct).toBe(0)

    const second = countingLine("hello world")
    xtermLineToChunks(second.line)
    const b = second.counts()
    expect(b.construct).toBe(0)
    expect(b.getChars).toBe(a.getChars)
    expect(b.getChars).toBeGreaterThan(0)
  })
})

describe("xtermLineToChunks — run boundaries survive scratch reuse", () => {
  it("keeps an interior blank between two styled runs", () => {
    const cells = [styledCell("A"), styledCell("B"), cell(" "), styledCell("C"), styledCell("D")]
    const line = {
      length: 5,
      getCell: (index: number, scratch?: ReturnType<typeof cell>) => {
        const src = cells[index] ?? cell("")
        return scratch ? Object.assign(scratch, src) : src
      },
    }
    const chunks = xtermLineToChunks(line)
    expect(chunks.map((c) => c.text)).toEqual(["AB", " ", "CD"])
    expect(chunks[0]?.attributes).toBe(chunks[2]?.attributes)
    expect(chunks[1]?.attributes).toBeUndefined()
  })
})
