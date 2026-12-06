import { describe, expect, test } from "bun:test"
import { absolutizeCssUrls, collectWorkerFontFaces, parseFamilyNames } from "../src/term-worker-fonts.ts"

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

  test("collectWorkerFontFaces picks matching families plus Nerd Symbols with descriptors", () => {
    const faces = collectWorkerFontFaces('"JetBrains Mono", monospace', [
      {
        family: "Rove Nerd Symbols",
        src: 'url("./symbols.woff2") format("woff2")',
        unicodeRange: "U+E000-F8FF",
        baseHref: "http://127.0.0.1:7878/assets/app.css",
      },
      {
        family: "JetBrains Mono",
        src: 'url("/assets/jb-400.woff2") format("woff2")',
        weight: "400",
        style: "normal",
        baseHref: "http://127.0.0.1:7878/assets/app.css",
      },
      {
        family: "Maple Mono",
        src: 'url("/assets/maple.woff2") format("woff2")',
        baseHref: "http://127.0.0.1:7878/assets/app.css",
      },
    ])
    expect(faces).toEqual([
      {
        family: "Rove Nerd Symbols",
        source: 'url("http://127.0.0.1:7878/assets/symbols.woff2") format("woff2")',
        descriptors: { unicodeRange: "U+E000-F8FF" },
      },
      {
        family: "JetBrains Mono",
        source: 'url("http://127.0.0.1:7878/assets/jb-400.woff2") format("woff2")',
        descriptors: { weight: "400", style: "normal" },
      },
    ])
  })
})
