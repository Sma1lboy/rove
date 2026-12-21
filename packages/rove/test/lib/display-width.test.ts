import { charWidth, displayWidth, padEndCells } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import { describe, expect, it } from "vitest"

describe("charWidth", () => {
  it("counts CJK ideographs, kana, and fullwidth forms as two cells", () => {
    expect(charWidth("中".codePointAt(0) as number)).toBe(2)
    expect(charWidth("あ".codePointAt(0) as number)).toBe(2)
    expect(charWidth("Ａ".codePointAt(0) as number)).toBe(2)
    expect(charWidth("한".codePointAt(0) as number)).toBe(2)
  })

  it("counts C0 / DEL / C1 control characters as zero (non-printing)", () => {
    expect(charWidth(0x00)).toBe(0)
    expect(charWidth(0x09)).toBe(0)
    expect(charWidth(0x1b)).toBe(0)
    expect(charWidth(0x1f)).toBe(0)
    expect(charWidth(0x7f)).toBe(0)
    expect(charWidth(0x80)).toBe(0)
    expect(charWidth(0x85)).toBe(0)
    expect(charWidth(0x9f)).toBe(0)
    expect(charWidth(0x20)).toBe(1)
    expect(charWidth(0xa0)).toBe(1)
  })

  it("counts combining diacritical / bidi / variation-selector marks as zero", () => {
    expect(charWidth(0x0301)).toBe(0)
    expect(charWidth(0x200b)).toBe(0)
    expect(charWidth(0xfe0f)).toBe(0)
    expect(charWidth(0xfeff)).toBe(0)
  })
})

describe("displayWidth", () => {
  it("sums cells across a mixed CJK / ASCII string", () => {
    expect(displayWidth("ab中c")).toBe(5)
    expect(displayWidth("你好, world")).toBe(11)
  })

  it("measures decomposed (NFD) Hangul the same as precomposed", () => {
    const precomposed = "한글"
    const decomposed = precomposed.normalize("NFD")
    expect(decomposed.length).toBeGreaterThan(precomposed.length)
    expect(displayWidth(precomposed)).toBe(4)
    expect(displayWidth(decomposed)).toBe(4)
  })

  it("measures decomposed (NFD) voiced kana the same as precomposed", () => {
    const precomposed = "がぱ"
    const decomposed = precomposed.normalize("NFD")
    expect(decomposed.length).toBeGreaterThan(precomposed.length)
    expect(displayWidth(precomposed)).toBe(4)
    expect(displayWidth(decomposed)).toBe(4)
  })

  it("does not count a combining half mark as an extra cell", () => {
    expect(displayWidth("a︦")).toBe(1)
  })

  it("does not count control characters toward a string's cell width", () => {
    expect(displayWidth("a\x1bb")).toBe(2)
    expect(displayWidth("a\x00b")).toBe(2)
    expect(displayWidth("\x07中")).toBe(2)
    expect(displayWidth("a\x1b\u0301b")).toBe(2)
  })

  it("counts an astral character once, not as two UTF-16 units", () => {
    const ext = "𠀀"
    expect(ext.length).toBe(2)
    expect(displayWidth(ext)).toBe(2)
  })

  it("sums wide enclosed-ideograph glyphs over code points, not UTF-16 units", () => {
    expect(displayWidth("🈚x")).toBe(3)
    expect(displayWidth("🀄🃏")).toBe(4)
  })
})

describe("padEndCells", () => {
  it("pads a wide CJK string by cells, not code units", () => {
    expect(padEndCells("中文", 6)).toBe("中文  ")
    expect(padEndCells("中文", 4)).toBe("中文")
  })
})
