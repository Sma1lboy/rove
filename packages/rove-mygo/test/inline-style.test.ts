import { expect, test } from "bun:test"
import { cascade } from "../src/css/cascade.ts"

const lines = (property: string, value: string) => Object.fromEntries(cascade("", new Map([[property, value]])))

test("an inline grid-column or grid-row sets both of its lines", () => {
  expect(lines("grid-column", "3")).toEqual({ "grid-column-start": "3", "grid-column-end": "auto" })
  expect(lines("grid-row", "1 / -1")).toEqual({ "grid-row-start": "1", "grid-row-end": "-1" })
})
