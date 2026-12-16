import { expect, test } from "bun:test"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { EDITED_OPS } from "../src/lib/optimistic.ts"

function unexcusedRawSends(): string[] {
  const src = join(import.meta.dir, "../src")
  const ops = [...EDITED_OPS, "tab.close", "tab.rename"].map((op) => op.replace(".", "\\."))
  const raw = new RegExp(`request(?:<[^(]*>)?\\(\\s*"(${ops.join("|")})"`, "g")
  return (readdirSync(src, { recursive: true }) as string[])
    .filter((name) => /\.tsx?$/.test(name) && name !== "model.ts")
    .flatMap((name) => {
      const text = readFileSync(join(src, name), "utf8")
      return [...text.matchAll(raw)].flatMap((hit) => {
        const before = text.slice(0, hit.index).split("\n")
        const excused = [before.at(-1), before.at(-2)].some((line) => line?.includes("act-ok:"))
        return excused ? [] : [`${name}:${before.length} ${hit[1]}`]
      })
    })
}

test("ops the page can draw on the click are sent through the model", () => {
  expect(unexcusedRawSends()).toEqual([])
})
