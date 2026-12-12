import { expect, it } from "vitest"
import { generate, pairs } from "../../scripts/propose-guard.ts"
import type { Case } from "../../scripts/replay-reviews.ts"

function row(pr: number, introduced: string[], resolved: string[] = []): Case {
  return { head: String(pr), pr, level: "L2", signals: [], introduced, resolved }
}
it("requires independent repaired PRs rather than repeated findings on one PR", () => {
  const bad = row(1, ["A", "B"])
  const fix = row(2, [], ["A", "B"])
  expect(pairs([bad, bad, fix, fix])).toHaveLength(1)
  expect(pairs([fix, bad])).toHaveLength(0)
  expect(generate([bad])).toBeUndefined()
  const result = pairs([bad, fix, row(3, ["A"]), row(4, [], ["A"])])
  expect(result.map((p) => [p.broken.pr, p.fixed.pr])).toEqual([
    [1, 2],
    [3, 4],
  ])
})
