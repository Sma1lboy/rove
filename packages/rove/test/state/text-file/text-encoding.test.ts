import { TEXT_ENCODINGS, type TextEncoding, decodeText, encodeText } from "@sma1lboy/rove-daemon/text-encoding.ts"
import { expect, it } from "vitest"

const WRITTEN_BY_PYTHON: Record<TextEncoding, readonly [text: string, hex: string]> = {
  "utf-8": ["\uFEFFé", "efbbbfc3a9"],
  gb18030: ["城,€ü😀ö", "b3c72ca2e3a8b99439fc3681308b32"],
  big5: ["中文", "a4a4a4e5"],
  shift_jis: ["日本ｱ", "93fa967bb1"],
  "euc-kr": ["한글", "c7d1b1db"],
  "windows-1252": ["café €", "636166e92080"],
  "utf-16le": ["\uFEFF城", "fffece57"],
  "utf-16be": ["\uFEFF城", "feff57ce"],
}

it.each(TEXT_ENCODINGS)("%s reads and writes the bytes other programs use", (encoding) => {
  const [text, hex] = WRITTEN_BY_PYTHON[encoding]
  const written = encodeText(text, encoding)
  expect("bytes" in written && written.bytes.toString("hex")).toBe(hex)
  expect(decodeText(Buffer.from(hex, "hex"), encoding)).toEqual({ text, encoding })
})

it.each(TEXT_ENCODINGS)("%s gives back exactly the bytes it read, or does not open them", (encoding) => {
  let seed = 7
  const next = (below: number) => {
    seed = (seed * 48271) % 2147483647
    return seed % below
  }
  let opened = 0
  for (let round = 0; round < 3000; round++) {
    const bytes = Buffer.from(Array.from({ length: 2 * (1 + next(3)) }, () => 1 + next(255)))
    const read = decodeText(bytes, encoding)
    if ("readOnly" in read) continue
    opened++
    const back = encodeText(read.text, encoding)
    expect("bytes" in back && back.bytes.toString("hex")).toBe(bytes.toString("hex"))
  }
  expect(opened).toBeGreaterThan(20)
})

it("opens by itself only what it can be sure of", () => {
  expect(decodeText(Buffer.from("one\r\ntwo\n城"))).toEqual({ text: "one\r\ntwo\n城", encoding: "utf-8" })
  expect(decodeText(Buffer.from("fffe610062000d000a00", "hex"))).toEqual({
    text: "\uFEFFab\r\n",
    encoding: "utf-16le",
  })
  expect(decodeText(Buffer.from("b3c7cad0", "hex"))).toEqual({ readOnly: "encoding" })
  expect(decodeText(Buffer.from("caf\xe9", "latin1"))).toEqual({ readOnly: "encoding" })
  expect(decodeText(Buffer.from([0x61, 0, 0x62]))).toEqual({ readOnly: "binary" })
  expect(decodeText(Buffer.from("fffe00006100", "hex"))).toEqual({ readOnly: "binary" })
})

it("names the characters an encoding does not have", () => {
  expect(encodeText("a城b😀城", "windows-1252")).toEqual({ missing: ["城", "😀"] })
  expect(encodeText("한", "shift_jis")).toEqual({ missing: ["한"] })
})
