import { describe, expect, test } from "vitest"
import { PICKER_MAX_VISIBLE, pickerVisibleRows, windowAround } from "../../src/tui/component/new-task-dialog/state.ts"

describe("pickerVisibleRows", () => {
  test("a tall terminal keeps the full window — desktop layout unchanged", () => {
    expect(pickerVisibleRows(40)).toBe(PICKER_MAX_VISIBLE)
    expect(pickerVisibleRows(60)).toBe(PICKER_MAX_VISIBLE)
  })

  test("24 rows — the regression height — yields a window the card can hold", () => {
    expect(pickerVisibleRows(24)).toBeLessThan(PICKER_MAX_VISIBLE)
    expect(pickerVisibleRows(24)).toBeGreaterThanOrEqual(2)
  })

  test.each([0, 1, 10, 18, 20])("never returns fewer than two rows at height %i", (h) => {
    expect(pickerVisibleRows(h)).toBeGreaterThanOrEqual(2)
  })

  test("monotonic in height — a taller terminal never shows fewer rows", () => {
    const rows = Array.from({ length: 51 }, (_, i) => pickerVisibleRows(10 + i))
    expect(rows).toEqual([...rows].sort((a, b) => a - b))
  })

  test.each([0, 7, 15, 29])("a shrunk window still reaches entry %i by scrolling", (cursor) => {
    const list = Array.from({ length: 30 }, (_, i) => `branch-${i}`)
    const cap = pickerVisibleRows(24)
    const w = windowAround(list, cursor, cap)
    expect(w.items.length).toBe(cap)
    expect(cursor).toBeGreaterThanOrEqual(w.start)
    expect(cursor).toBeLessThan(w.start + w.items.length)
    expect(w.total).toBe(30)
  })
})
