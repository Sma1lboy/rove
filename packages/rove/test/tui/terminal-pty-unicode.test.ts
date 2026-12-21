import { charWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import { describe, expect, it } from "vitest"
import { FakeTransportPty } from "./pty-fake"

describe("XtermTaskPty unicode widths", () => {
  it("measures emoji as two cells, matching the overlay's charWidth table", async () => {
    const pty = new FakeTransportPty({ taskId: "t1", cwd: "/wt", cols: 40, rows: 6, scrollback: 10 })

    await pty.pump("🚀x")

    expect(charWidth(0x1f680)).toBe(2)
    expect(pty.captureCursor()).toEqual({ x: 3, y: 0 })
    pty.kill()
  })
})
