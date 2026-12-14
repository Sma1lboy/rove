import { expect, test } from "bun:test"
import * as coreGrid from "@sma1lboy/rove-core/lib/celestial/grid.ts"
import { orbitFrame as coreOrbit } from "@sma1lboy/rove-core/lib/celestial/orbit.ts"
import { cometFrame as coreComet, ringsFrame as coreRings } from "@sma1lboy/rove-core/lib/celestial/scenes.ts"
import * as uiGrid from "@sma1lboy/rove-ui/celestial-grid.ts"
import { orbitFrame } from "@sma1lboy/rove-ui/celestial-orbit.ts"
import { cometFrame, ringsFrame } from "@sma1lboy/rove-ui/celestial-scenes.ts"

test("Rove UI's planets are the same cells the TUI draws", () => {
  expect(uiGrid.COLS).toBe(coreGrid.COLS)
  expect(uiGrid.ROWS).toBe(coreGrid.ROWS)
  const pairs = [
    [orbitFrame, coreOrbit],
    [ringsFrame, coreRings],
    [cometFrame, coreComet],
  ] as const
  for (const [ui, core] of pairs)
    for (const t of [0, 0.4, 7, 13.25, 60]) {
      const a = new Uint8Array(uiGrid.COLS * uiGrid.ROWS)
      const b = new Uint8Array(coreGrid.COLS * coreGrid.ROWS)
      ui(a, t)
      core(b, t)
      expect(a).toEqual(b)
    }
})
