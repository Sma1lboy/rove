import { countPorcelain } from "@sma1lboy/rove-daemon/daemon/worktree/worktree-changes-collector.ts"
import { describe, expect, it } from "vitest"

describe("countPorcelain agrees with parsePorcelainRows", () => {
  it("skips a status pair with no path (the laxer counter added it)", () => {
    expect(countPorcelain("M  ")).toEqual({ added: 0, deleted: 0 })
    expect(countPorcelain("M  a.txt\nM  ")).toEqual({ added: 1, deleted: 0 })
  })

  it("skips a line with no separator in column 3 (the laxer counter added it)", () => {
    expect(countPorcelain("fatal: not a git repository")).toEqual({ added: 0, deleted: 0 })
    expect(countPorcelain("MMM")).toEqual({ added: 0, deleted: 0 })
  })

  it("still counts the real shapes: staged/unstaged, deletes on either side, renames, quoted paths", () => {
    const out = [
      "M  src/a.ts",
      " M src/b.ts",
      "D  src/gone.ts",
      " D src/vanished.ts",
      '?? "src/has space.txt"',
      'R  "src/old name.txt" -> "src/new name.txt"',
      "## main...origin/main",
    ].join("\n")
    expect(countPorcelain(out)).toEqual({ added: 4, deleted: 2 })
  })

  it("tolerates CRLF and a trailing blank line", () => {
    expect(countPorcelain("M  a.txt\r\nD  b.txt\r\n")).toEqual({ added: 1, deleted: 1 })
  })
})
