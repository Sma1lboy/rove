import { expect, test } from "bun:test"
import { readableSource } from "../src/sessions/preview-load.ts"

const client = (bytes: Uint8Array) => ({
  async request<T>(): Promise<T> {
    return { mime: "", size: bytes.length, offset: 0, version: "1", base64: Buffer.from(bytes).toString("base64") } as T
  },
})
const at = { taskId: "t1", path: "a.csv" }
const garbled = (bytes: Uint8Array) => ({ kind: "code", text: new TextDecoder().decode(bytes) })

test("a GBK or UTF-16 file reads right in its source view", async () => {
  const gbk = Uint8Array.from([0xb1, 0xb1, 0xbe, 0xa9, 0x2c, 0x31, 0x0a])
  expect(await readableSource(client(gbk), at, garbled(gbk))).toEqual({ kind: "code", text: "北京,1\n" })
  const wide = new Uint8Array([0xff, 0xfe, ...Buffer.from("北,1\n", "utf16le")])
  expect(await readableSource(client(wide), at, { kind: "binary", image: false })).toEqual({
    kind: "code",
    text: "北,1\n",
  })
})

test("a source that is right, binary or unreadable stays as it came", async () => {
  const none = { request: () => Promise.reject(new Error("asked")) }
  const plain = { kind: "code", text: "a,b\n" }
  expect(await readableSource(none, at, plain)).toBe(plain)
  const marked = { kind: "code", text: "a \ufffd b" }
  expect(await readableSource(client(new TextEncoder().encode(marked.text)), at, marked)).toBe(marked)
  expect(await readableSource(none, at, marked)).toBe(marked)
  const binary = { kind: "binary", image: false }
  expect(await readableSource(client(Uint8Array.from([0, 1, 2, 0xff, 0])), at, binary)).toBe(binary)
})
