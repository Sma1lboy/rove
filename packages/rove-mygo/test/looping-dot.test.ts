import { afterAll, expect, test } from "bun:test"
import { S } from "../src/box/state.ts"
import { install } from "../src/capabilities/animation.ts"
import { STEP_MS, dotLevels } from "../../rove-ui/src/status-dots-levels.ts"

install()
const real = performance.now
afterAll(() => {
  performance.now = real
})

// The loops a dot is taken for when it appears at this step.
function known(look: "working" | "waiting", first: number, slow: number): number[] {
  let now = 0
  performance.now = () => now
  const el: any = { bx: { id: 1 }, inline: new Map() }
  const turns: number[] = []
  for (let step = first; step < first + 400; step++) {
    now += STEP_MS
    el.inline.set("opacity", dotLevels(look, step, Number.POSITIVE_INFINITY, slow)[0]!.toFixed(3))
    S.fade(el)
    for (const [op, , , , turn] of S.ops.splice(0) as any[]) if (op === "lo") turns.push(turn)
  }
  return turns
}

for (const [look, slow, turn] of [
  ["working", 1, 1200],
  ["working", 3, 3600],
  ["waiting", 1, 1600],
] as const)
  test(`${look} dots, ${slow} times slower, are one loop of ${turn} ms whenever they appear`, () => {
    for (let first = 0; first < 60; first++) expect(known(look, first, slow)).toEqual([turn])
  })

test("slow waiting dots, still for longer than a loop may be, are never taken for one", () => {
  for (let first = 0; first < 60; first++) expect(known("waiting", first, 3)).toEqual([])
})
