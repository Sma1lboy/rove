import { quoteShellArg, quoteShellArgv } from "@sma1lboy/rove-core/lib/pure/shell-command.ts"
import { describe, expect, test } from "vitest"

describe("shell-command quoting", () => {
  test("can pass simple tokens through bare when requested", () => {
    expect(quoteShellArgv(["claude", "--model", "sonnet"], { bareSafe: true })).toBe("claude --model sonnet")
    expect(quoteShellArgv(["a b", "x;y", "$(whoami)"], { bareSafe: true })).toBe("'a b' 'x;y' '$(whoami)'")
  })

  test("quotes for a Windows shell with double quotes, MSVCRT style", () => {
    const win = { bareSafe: true, windows: true }
    expect(quoteShellArgv(["rove", "hook", "turn-complete", "--engine", "codex"], win)).toBe(
      "rove hook turn-complete --engine codex",
    )
    expect(quoteShellArgv(["C:\\Program Files\\rove\\rove.exe", "hook"], win)).toBe(
      '"C:\\Program Files\\rove\\rove.exe" hook',
    )
    expect(quoteShellArg('say "hi"', { windows: true })).toBe('"say \\"hi\\""')
    expect(quoteShellArg("C:\\dir\\", { windows: true })).toBe('"C:\\dir\\\\"')
  })
})
