import { describe, expect, it } from "vitest"
import { extractOscTitle } from "../../src/tui/panes/terminal/pty-types"

describe("extractOscTitle", () => {
  it("reads OSC 0 and OSC 2 title payloads, BEL- or ST-terminated", () => {
    expect(extractOscTitle("hello \x1b]0;my cool title\x07 world")).toBe("my cool title")
    expect(extractOscTitle("\x1b]2;vim\x1b\\")).toBe("vim")
  })

  it("returns the LAST title escape when a chunk carries more than one", () => {
    expect(extractOscTitle("\x1b]2;first\x07 then \x1b]2;second\x07")).toBe("second")
  })

  it("returns null when the chunk has no title escape", () => {
    expect(extractOscTitle("just plain output\n")).toBeNull()
  })
})
