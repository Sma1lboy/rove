import { expect, test } from "bun:test"
import { parseMacTopMem } from "../src/memory-log"

test("parseMacTopMem converts macOS top memory units to rounded megabytes", () => {
  const sample = [
    "Processes: 412 total, 2 running",
    "PID    MEM",
    "57864  44M+",
    "57866  1.5G-",
    "57867  9216K",
    "57897  524288B",
  ].join("\n")
  const parsed = parseMacTopMem(sample)
  expect(parsed.get(57864)).toBe(44)
  expect(parsed.get(57866)).toBe(1536)
  expect(parsed.get(57867)).toBe(9)
  expect(parsed.get(57897)).toBe(1)
})
