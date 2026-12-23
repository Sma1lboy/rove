import { expect, test } from "bun:test"
import { PART_BYTES, readFileParts } from "../src/artifacts/file-parts.ts"

const file = (bytes: Uint8Array, versionAt: (call: number) => string = () => "v1") => {
  const asked: number[] = []
  const client = {
    async request<T>(_op: string, args: Record<string, unknown> = {}): Promise<T> {
      const offset = args.offset as number
      asked.push(offset)
      const part = bytes.subarray(offset, offset + (args.length as number))
      const base64 = Buffer.from(part).toString("base64")
      return { mime: "text/csv", size: bytes.length, offset, version: versionAt(asked.length), base64 } as T
    },
  }
  return { client, asked }
}
const source = { taskId: "t1", path: "a.csv" }
const data = Uint8Array.from({ length: PART_BYTES * 2 + 7 }, (_, i) => i % 251)

test("a file larger than one part arrives whole and in order", async () => {
  const { client, asked } = file(data)
  const seen: number[] = []
  const read = await readFileParts(client, source, { maxBytes: 1e9, onProgress: (at) => seen.push(at) })
  expect(Buffer.from(read.bytes).equals(Buffer.from(data))).toBe(true)
  expect(read.whole).toBe(true)
  expect(asked).toEqual([0, PART_BYTES, PART_BYTES * 2])
  expect(seen.at(-1)).toBe(data.length)
})

test("a cap stops the read there and says the file goes on", async () => {
  const { client } = file(data)
  const read = await readFileParts(client, source, { maxBytes: 100 })
  expect([read.bytes.length, read.size, read.whole]).toEqual([100, data.length, false])
})

test("a file that changes between parts is read again from the start, and not forever", async () => {
  const once = file(data, (call) => (call === 1 ? "old" : "new"))
  const read = await readFileParts(once.client, source, { maxBytes: 1e9 })
  expect(read.version).toBe("new")
  expect(once.asked.slice(0, 3)).toEqual([0, PART_BYTES, 0])
  const always = file(data, String)
  await expect(readFileParts(always.client, source, { maxBytes: 1e9 })).rejects.toThrow("keeps changing")
})

test("an empty file is whole, and an aborted read stops asking", async () => {
  expect((await readFileParts(file(new Uint8Array()).client, source, { maxBytes: 10 })).whole).toBe(true)
  const { client, asked } = file(data)
  const stop = new AbortController()
  const reading = readFileParts(client, source, { maxBytes: 1e9, signal: stop.signal, onProgress: () => stop.abort() })
  await expect(reading).rejects.toThrow()
  expect(asked).toEqual([0])
})
