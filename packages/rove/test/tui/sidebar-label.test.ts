import { describe, expect, it } from "vitest"

import { approxCellWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import { spacedTitle, truncateTitle } from "../../src/tui/panes/sidebar/labels"

describe("sidebar row labels", () => {
  it("keeps the glyph-to-title spacer inside the label", () => {
    expect(spacedTitle("rove", 12)).toBe(" rove")
  })

  it("preserves the spacer when the title is ellipsised", () => {
    expect(spacedTitle("delta_project", 6)).toBe(" delta…")
  })

  it("does not bake spacing into plain title truncation", () => {
    expect(truncateTitle("delta_project", 6)).toBe("delta…")
  })

  it("spends a CJK title against cells, not code points", () => {
    const title = "终端渲染说明"
    expect([...title].length).toBe(6)
    expect(approxCellWidth(title)).toBe(12)
    expect(approxCellWidth(truncateTitle(title, 6))).toBeLessThanOrEqual(6)
    expect(truncateTitle(title, 6)).toBe("终端…")
  })
})
