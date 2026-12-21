import { expect, test } from "bun:test"
import * as core from "@sma1lboy/rove-core/lib/pure/display/status-dots.ts"
import * as ui from "@sma1lboy/rove-ui/status-dots-levels.ts"

test("Rove UI's status dots are the same numbers the TUI draws", () => {
  expect(ui.STEP_MS).toBe(core.STEP_MS)
  expect(ui.DOT_SHAPE).toEqual(core.DOT_SHAPE)
  const looks: core.DotLook[] = ["working", "waiting", "paused", "error", "done", "idle"]
  for (const look of looks)
    for (let step = 0; step < 60; step++)
      for (const held of [0, 1, 3, 7, 12, Number.POSITIVE_INFINITY])
        for (const slow of [1, 3]) {
          expect(ui.dotLevels(look, step, held, slow)).toEqual(core.dotLevels(look, step, held, slow))
          expect(ui.dotsMove(look, held)).toBe(core.dotsMove(look, held))
        }
})
