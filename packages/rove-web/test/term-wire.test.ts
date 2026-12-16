import { describe, expect, test } from "bun:test"
import { decode } from "../src/terminal/term-wire.ts"

describe("term-wire decode", () => {
  test("decodes empty, ASCII, UTF-8, and full 0..255 binary payloads identically to byte values", () => {
    expect(decode("")).toEqual(new Uint8Array(0))
    const allBytes = Uint8Array.from({ length: 256 }, (_, i) => i)
    const b64 = Buffer.from(allBytes).toString("base64")
    expect(decode(b64)).toEqual(allBytes)
    const utf8 = new Uint8Array(new TextEncoder().encode("\x1b[32mINFO\x1b[0m 中文 🚀 \u{10EEEE}"))
    expect(decode(Buffer.from(utf8).toString("base64"))).toEqual(utf8)
  })

  test("falls back cleanly when Uint8Array.fromBase64 is unavailable", () => {
    const ctor = Uint8Array as unknown as { fromBase64?: unknown }
    const orig = ctor.fromBase64
    ctor.fromBase64 = undefined
    try {
      const bytes = new Uint8Array([0, 27, 91, 51, 50, 109, 244, 142, 187, 174, 255])
      expect(decode(Buffer.from(bytes).toString("base64"))).toEqual(bytes)
    } finally {
      ctor.fromBase64 = orig
    }
  })
})
