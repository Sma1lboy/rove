import { appendFile, mkdtemp, truncate, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { STOP, scanJsonlFromEnd } from "@sma1lboy/rove-core/engine/transcript-tail.ts"
import { expect, it } from "vitest"

const tmp = async (name: string) => path.join(await mkdtemp(path.join(tmpdir(), "rove-tail-")), name)
const pickN = (r: Record<string, unknown>) => (typeof r.n === "number" ? r.n : undefined)
const pickText = (r: Record<string, unknown>) => (typeof r.text === "string" ? r.text : undefined)

it("reads only the tail of a file far past the old 100 MB cap", async () => {
  const file = await tmp("big.jsonl")
  await writeFile(file, `${JSON.stringify({ n: 1 })}\n`)
  await truncate(file, 300 * 1024 * 1024)
  await appendFile(file, `\n${JSON.stringify({ n: 2 })}\n${JSON.stringify({ other: true })}\n`)
  const scan = await scanJsonlFromEnd(file, pickN)
  expect(scan.value).toBe(2)
  expect(scan.bytesRead).toBeLessThanOrEqual(64 * 1024)
})

it("answers from the stat stamp until the file grows, then rereads the tail", async () => {
  const file = await tmp("grow.jsonl")
  await writeFile(file, `${JSON.stringify({ n: 1 })}\n`)
  expect((await scanJsonlFromEnd(file, pickN)).value).toBe(1)
  expect(await scanJsonlFromEnd(file, pickN)).toEqual({ value: 1, bytesRead: 0 })
  await appendFile(file, `${JSON.stringify({ n: 2 })}\n`)
  const again = await scanJsonlFromEnd(file, pickN)
  expect(again.value).toBe(2)
  expect(again.bytesRead).toBeGreaterThan(0)
})

it("joins a line that spans chunks, with a multibyte character cut by the chunk edge", async () => {
  const file = await tmp("span.jsonl")
  const text = `${"é".repeat(100_000)}字`
  await writeFile(file, `${JSON.stringify({ text })}\n${JSON.stringify({ filler: "x".repeat(64 * 1024 - 7) })}\n`)
  expect((await scanJsonlFromEnd(file, pickText)).value).toBe(text)
  for (let shift = 0; shift < 3; shift++) {
    const shifted = await tmp(`shift-${shift}.jsonl`)
    await writeFile(shifted, `${JSON.stringify({ text })}\n${"\n".repeat(shift)}`)
    expect((await scanJsonlFromEnd(shifted, pickText)).value).toBe(text)
  }
})

it("skips a half-written last line and reads the line before it", async () => {
  const file = await tmp("half.jsonl")
  await writeFile(file, `${JSON.stringify({ n: 1 })}\n{"n":2,"tail":"still writ`)
  expect((await scanJsonlFromEnd(file, pickN)).value).toBe(1)
})

it("stops at STOP without reaching older lines", async () => {
  const file = await tmp("stop.jsonl")
  await writeFile(file, `${JSON.stringify({ n: 1 })}\n${JSON.stringify({ boundary: true })}\n`)
  const scan = await scanJsonlFromEnd(file, (r) => (r.boundary ? STOP : pickN(r)))
  expect(scan.value).toBeUndefined()
})
