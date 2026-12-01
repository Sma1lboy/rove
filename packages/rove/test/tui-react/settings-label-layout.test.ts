import { LABEL_COLUMN_MAX, generalLabelLayout } from "@sma1lboy/rove-client/settings/model.ts"
import { describe, expect, test } from "vitest"

const rowCells = (width: number, padX: number) => width - padX * 2 - 14 - 2 - 2

describe("generalLabelLayout", () => {
  test("a desktop terminal keeps the full aligned column and its hints", () => {
    expect(generalLabelLayout(110, 2)).toEqual({ labelColumn: LABEL_COLUMN_MAX, showHint: true })
    expect(generalLabelLayout(80, 2)).toEqual({ labelColumn: LABEL_COLUMN_MAX, showHint: true })
  })

  test("46 columns (phone SSH, narrow padding): drops the hint, stops padding", () => {
    expect(rowCells(46, 1)).toBe(26)
    const { labelColumn, showHint } = generalLabelLayout(46, 1)
    expect(showHint).toBe(false)
    expect(labelColumn).toBe(0)
  })

  test("50 columns: the width where a 30-cell pad consumed the budget exactly", () => {
    expect(rowCells(50, 1)).toBe(30)
    expect(generalLabelLayout(50, 1).showHint).toBe(false)
  })

  test("the label column never exceeds what the row owns", () => {
    const rows = Array.from({ length: 171 }, (_, i) => 30 + i).flatMap((width) =>
      [1, 2].map((padX) => ({ width, padX, cells: rowCells(width, padX), ...generalLabelLayout(width, padX) })),
    )
    expect(rows.filter((r) => r.labelColumn > Math.max(0, r.cells))).toEqual([])
    expect(rows.filter((r) => r.showHint && r.cells - r.labelColumn < 18)).toEqual([])
  })

  test("in between, the hint keeps its share and the label takes the rest", () => {
    const { labelColumn, showHint } = generalLabelLayout(64, 2)
    expect(showHint).toBe(true)
    expect(labelColumn).toBeLessThan(LABEL_COLUMN_MAX)
    expect(labelColumn).toBeGreaterThan(0)
  })
})
