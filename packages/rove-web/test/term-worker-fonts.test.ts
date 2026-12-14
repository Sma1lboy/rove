import { describe, expect, test } from "bun:test"
import {
  absolutizeCssUrls,
  collectWorkerFontFaces,
  isEssentialRange,
  parseFamilyNames,
  primaryFontUrl,
} from "../src/term-worker-fonts.ts"

describe("term-worker-fonts", () => {
  test("parseFamilyNames strips quotes and always includes Rove Nerd Symbols", () => {
    const names = parseFamilyNames("\"JetBrains Mono\", 'SF Mono', monospace")
    expect(names.has("jetbrains mono")).toBe(true)
    expect(names.has("sf mono")).toBe(true)
    expect(names.has("rove nerd symbols")).toBe(true)
  })

  test("absolutizeCssUrls resolves relative font URLs against stylesheet href", () => {
    const out = absolutizeCssUrls(
      'url("./fonts/symbols-nerd-font-mono.woff2") format("woff2"), url(/assets/jb.woff) format("woff")',
      "http://127.0.0.1:7878/assets/index.css",
    )
    expect(out).toBe(
      'url("http://127.0.0.1:7878/assets/fonts/symbols-nerd-font-mono.woff2") format("woff2"), url("http://127.0.0.1:7878/assets/jb.woff") format("woff")',
    )
  })

  test("primaryFontUrl prefers woff2 over woff", () => {
    expect(
      primaryFontUrl(
        'url("/assets/jb.woff") format("woff"), url("./jb.woff2") format("woff2")',
        "http://127.0.0.1:7878/assets/index.css",
      ),
    ).toBe("http://127.0.0.1:7878/assets/jb.woff2")
  })

  test("isEssentialRange keeps Nerd Symbols and Latin subsets, skips non-Latin subsets", () => {
    expect(isEssentialRange("Rove Nerd Symbols", "U+E000-F8FF")).toBe(true)
    expect(isEssentialRange("Rove Terminal Symbols", "U+23F8-23FA")).toBe(true)
    expect(isEssentialRange("JetBrains Mono", "U+0000-00FF, U+0131")).toBe(true)
    // What Chrome's CSSOM actually returns for that rule.
    expect(isEssentialRange("JetBrains Mono", "U+0-FF, U+131, U+152-153")).toBe(true)
    expect(isEssentialRange("JetBrains Mono", "U+100-2BA, U+2BD-2C5")).toBe(false)
    expect(isEssentialRange("JetBrains Mono", "U+0400-045F, U+0490-0491")).toBe(false)
    expect(isEssentialRange("JetBrains Mono", undefined)).toBe(true)
  })

  test("collectWorkerFontFaces keeps essential Latin weights and Nerd Symbols only", () => {
    const faces = collectWorkerFontFaces(
      '"JetBrains Mono", monospace',
      [
        {
          family: "Rove Nerd Symbols",
          src: 'url("./symbols.woff2") format("woff2")',
          unicodeRange: "U+E000-F8FF",
          baseHref: "http://127.0.0.1:7878/assets/app.css",
        },
        {
          family: "JetBrains Mono",
          src: 'url("/assets/jb-latin-400.woff2") format("woff2")',
          weight: "400",
          style: "normal",
          unicodeRange: "U+0000-00FF",
          baseHref: "http://127.0.0.1:7878/assets/app.css",
        },
        {
          family: "JetBrains Mono",
          src: 'url("/assets/jb-cyrillic-400.woff2") format("woff2")',
          weight: "400",
          style: "normal",
          unicodeRange: "U+0400-045F",
          baseHref: "http://127.0.0.1:7878/assets/app.css",
        },
        {
          family: "JetBrains Mono",
          src: 'url("/assets/jb-latin-500.woff2") format("woff2")',
          weight: "500",
          style: "normal",
          unicodeRange: "U+0000-00FF",
          baseHref: "http://127.0.0.1:7878/assets/app.css",
        },
      ],
      "http://127.0.0.1:7878/",
      400,
    )
    expect(faces).toEqual([
      {
        family: "Rove Nerd Symbols",
        source: 'url("http://127.0.0.1:7878/assets/symbols.woff2") format("woff2")',
        url: "http://127.0.0.1:7878/assets/symbols.woff2",
        descriptors: { unicodeRange: "U+E000-F8FF" },
      },
      {
        family: "JetBrains Mono",
        source: 'url("http://127.0.0.1:7878/assets/jb-latin-400.woff2") format("woff2")',
        url: "http://127.0.0.1:7878/assets/jb-latin-400.woff2",
        descriptors: { weight: "400", style: "normal", unicodeRange: "U+0000-00FF" },
      },
    ])
  })
})
