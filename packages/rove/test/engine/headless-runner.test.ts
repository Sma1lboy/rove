import { parseClaudeHeadlessArgs } from "@sma1lboy/rove-core/engine/claude-code-local/headless.ts"
import { typedInput } from "@sma1lboy/rove-core/engine/headless/host.ts"
import { describe, expect, it } from "vitest"

function typing() {
  const seen: string[] = []
  const feed = typedInput({
    line: (text) => seen.push(`line:${text}`),
    interrupt: (hard) => seen.push(hard ? "ctrl-c" : "esc"),
    cycle: () => seen.push("cycle"),
    echo: () => {},
  })
  return { seen, feed }
}

describe("headless runner input", () => {
  it("takes a bracketed paste with newlines as one message, even split across chunks", () => {
    const { seen, feed } = typing()
    feed("\x1b[200~first line\nsecond")
    feed(" line\x1b[20")
    feed("1~\r")
    expect(seen).toEqual(["line:first line\nsecond line"])
  })

  it("reads a lone Esc as interrupt, Shift+Tab as a mode change and other keys as nothing", () => {
    const { seen, feed } = typing()
    feed("\x1b")
    feed("\x1b[Z")
    feed("\x1b[A")
    feed("\x03")
    feed("hi\x7f\x7fok\r")
    expect(seen).toEqual(["esc", "cycle", "ctrl-c", "line:ok"])
  })

  it("reads the flags Rove adds for a Claude session", () => {
    expect(
      parseClaudeHeadlessArgs([
        "--model",
        "opus",
        "--dangerously-skip-permissions",
        "--settings",
        '{"skipDangerousModePermissionPrompt":true}',
        "--resume",
        "abc",
        "--add-dir=/tmp/x",
        "do",
        "this",
      ]),
    ).toEqual({
      resume: "abc",
      model: "opus",
      mode: "bypassPermissions",
      addDirs: ["/tmp/x"],
      prompt: "do this",
    })
  })
})
