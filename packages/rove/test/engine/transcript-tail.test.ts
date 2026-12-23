import { appendFile, mkdtemp, truncate, utimes, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import {
  STOP,
  followJsonl,
  scanJsonlFromEnd,
  startOfNthLast,
} from "@sma1lboy/rove-core/engine/history/transcript-tail.ts"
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

it("follows a file from the start of its last record, through a half-written line and a split UTF-8 character", async () => {
  const file = await tmp("follow.jsonl")
  await writeFile(file, `${JSON.stringify({ n: 1 })}\n`)
  await truncate(file, 300 * 1024 * 1024)
  const tailAt = 300 * 1024 * 1024 + 1
  await appendFile(file, `\n${JSON.stringify({ n: 2 })}\n${JSON.stringify({ other: true })}\n`)
  const seen: [string, number][] = []
  const follow = followJsonl<[string, number][]>({
    start: (p) => startOfNthLast(p, 1, (r) => typeof r.n === "number"),
    initial: () => seen,
    step: (state, line, offset) => void state.push([line.toString("utf8"), offset]),
  })
  const cold = await follow(file)
  expect(seen).toEqual([
    ['{"n":2}', tailAt],
    ['{"other":true}', tailAt + 8],
  ])
  expect(cold?.bytesRead).toBeLessThan(128 * 1024)
  const wide = JSON.stringify({ text: `${"a".repeat(1024 * 1024 - 3)}你好` })
  const cut = Buffer.from(wide).indexOf(Buffer.from("你")) + 1
  await appendFile(file, Buffer.from(wide).subarray(0, cut))
  expect((await follow(file))?.bytesRead).toBe(cut)
  expect(seen).toHaveLength(2)
  await appendFile(file, Buffer.concat([Buffer.from(wide).subarray(cut), Buffer.from("\n")]))
  await follow(file)
  expect(seen.at(-1)).toEqual([wide, tailAt + 8 + 15])
  expect(await follow(file)).toMatchObject({ bytesRead: 0 })
})

it("rereads a file rewritten in place at the same size", async () => {
  const file = await tmp("rewrite.jsonl")
  await writeFile(file, `${JSON.stringify({ n: 1 })}\n`)
  const follow = followJsonl<number[]>({
    start: async () => 0,
    initial: () => [],
    step: (state, line) => void state.push(JSON.parse(line.toString("utf8")).n),
  })
  expect((await follow(file))?.state).toEqual([1])
  await writeFile(file, `${JSON.stringify({ n: 7 })}\n`)
  const later = new Date(Date.now() + 1000)
  await utimes(file, later, later)
  expect((await follow(file))?.state).toEqual([7])
})
