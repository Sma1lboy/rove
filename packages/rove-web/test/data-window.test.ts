import { afterEach, describe, expect, test } from "bun:test"
import { openWork } from "../src/artifacts/data/data-work.ts"
import { MOST_HEIGHT, drawnHeight, rowWindow, scrollTopFor } from "../src/artifacts/data/row-window.ts"
import { columnSpan, tableColumns } from "../src/artifacts/data/table-columns.ts"
import { parseTable } from "../src/artifacts/data/table-parse.ts"
import type { OpenTable } from "../src/artifacts/data/work.ts"

describe("the rows on screen", () => {
  const VIEW = 600
  for (const rows of [10, 5_000, 2_000_000]) {
    test(`${rows} rows: every place fills the view, and the last row is reachable`, () => {
      const travel = Math.max(0, drawnHeight(rows, 28) - VIEW)
      for (const part of [0, 0.31, 0.5, 0.999, 1]) {
        const at = travel * part
        const { from, to, top } = rowWindow(at, VIEW, rows, 28)
        expect(top).toBeLessThanOrEqual(at + 0.01)
        expect(top + (to - from) * 28).toBeGreaterThanOrEqual(Math.min(at + VIEW, rows * 28) - 0.01)
        expect(to - from).toBeLessThan(45)
      }
      expect(rowWindow(travel, VIEW, rows, 28).to).toBe(rows)
    })
    test(`${rows} rows: going to a row puts it on screen, and a row on screen does not scroll`, () => {
      for (const row of [0, 7, rows >> 1, rows - 1]) {
        const at = scrollTopFor(row, 0, VIEW, rows, 28) ?? 0
        const { from, to } = rowWindow(at, VIEW, rows, 28)
        expect(row).toBeGreaterThanOrEqual(from)
        expect(row).toBeLessThan(to)
        const again = scrollTopFor(row, at, VIEW, rows, 28)
        expect(again === null || Math.abs(again - at) < 1).toBe(true)
      }
    })
  }
  test("the scroll surface stays under what browsers can draw", () => {
    expect(drawnHeight(2_000_000, 28)).toBe(MOST_HEIGHT)
  })
})

test("columns: names, numbers and the ones on screen", () => {
  const table = parseTable("name,total,\nAna,12.5,x\nBen,,y\n", ",")
  const columns = tableColumns(table, true, (n) => `Column ${n}`, 8)
  expect(columns.names).toEqual(["name", "total", "Column 3"])
  expect(columns.numeric).toEqual([false, true, false])
  expect(columnSpan([0, 100, 200, 300], 100, 200)).toEqual([1, 2])
  expect(columnSpan([0, 100, 200, 300], 0, 250)).toEqual([0, 3])
})

describe("without a worker", () => {
  const RealWorker = globalThis.Worker
  afterEach(() => {
    globalThis.Worker = RealWorker
  })
  const ask = {
    op: "table",
    path: "a.csv",
    bytes: new TextEncoder().encode("a,b\n1,2\n"),
    whole: true,
    encoding: "auto",
    delimiter: "auto",
  } as const
  test("the page does the work when a worker cannot be made", async () => {
    globalThis.Worker = class {
      constructor() {
        throw new Error("blocked")
      }
    } as unknown as typeof Worker
    expect((await openWork().ask<OpenTable>(ask)).table.rows).toBe(2)
  })
  test("the page takes over when the worker's file does not load", async () => {
    globalThis.Worker = class {
      onerror: (() => void) | null = null
      postMessage() {
        queueMicrotask(() => this.onerror?.())
      }
      terminate() {}
    } as unknown as typeof Worker
    expect((await openWork().ask<OpenTable>(ask)).table.rows).toBe(2)
  })
})
