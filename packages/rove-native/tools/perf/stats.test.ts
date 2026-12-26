import { expect, test } from "bun:test"
import { sampleProcessTree, summarize, summarizeFrames } from "./stats.ts"

test("summarize reports median, p95, min, max and mean", () => {
  const s = summarize([4, 1, 3, 2, 100])
  expect(s.n).toBe(5)
  expect(s.median).toBe(3)
  expect(s.min).toBe(1)
  expect(s.max).toBe(100)
  expect(s.mean).toBe(22)
  expect(s.p95).toBe(100)
})

test("summarizeFrames flags intervals over 20ms as dropped", () => {
  const f = summarizeFrames([8, 16, 21, 40], 20)
  expect(f.n).toBe(4)
  expect(f.dropped).toBe(2)
  expect(f.droppedPercent).toBe(50)
  expect(f.max).toBe(40)
})

test("sampleProcessTree includes the sampled root process", () => {
  const sample = sampleProcessTree(process.pid)
  expect(sample.pids).toContain(process.pid)
  expect(sample.rssKb).toBeGreaterThan(0)
})
