import {
  defaultEngineCommand,
  engineCommandKey,
  engineNameKey,
  parseEngineCommand,
} from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { describe, expect, it } from "vitest"

describe("parseEngineCommand", () => {
  it("keeps a quoted flag value with spaces as one argv element", () => {
    expect(parseEngineCommand('claude --append-system-prompt "be terse"')).toEqual([
      "claude",
      "--append-system-prompt",
      "be terse",
    ])
    expect(parseEngineCommand("codex --x 'a b c'")).toEqual(["codex", "--x", "a b c"])
  })

  it('keeps a quote attached to a flag (--flag="value with spaces") as one element', () => {
    expect(parseEngineCommand('claude --append-system-prompt="be terse"')).toEqual([
      "claude",
      "--append-system-prompt=be terse",
    ])
    expect(parseEngineCommand("codex --x='a b c'")).toEqual(["codex", "--x=a b c"])
  })

  it("concatenates adjacent quoted and unquoted spans within one token", () => {
    expect(parseEngineCommand('a"b c"d')).toEqual(["ab cd"])
  })

  it("runs an unterminated quote to the end of the string", () => {
    expect(parseEngineCommand('claude "be terse')).toEqual(["claude", "be terse"])
  })

  it("keeps backslashes inside single quotes and unescapes POSIX-quoted single quotes", () => {
    expect(
      parseEngineCommand(
        "'C:\\Users\\O'\\''Brien\\AppData\\Roaming\\npm\\bun.exe' 'C:\\Program Files\\rove-run.js' _headless claude",
      ),
    ).toEqual([
      "C:\\Users\\O'Brien\\AppData\\Roaming\\npm\\bun.exe",
      "C:\\Program Files\\rove-run.js",
      "_headless",
      "claude",
    ])
    expect(parseEngineCommand("C:\\Users\\alice\\bun.exe --version")).toEqual([
      "C:\\Users\\alice\\bun.exe",
      "--version",
    ])
  })
})

describe("defaultEngineCommand", () => {
  it("runs a custom engine id as a bare binary (not claude)", () => {
    expect(defaultEngineCommand("aider")).toEqual(["aider"])
  })
})

describe("engineCommandKey", () => {
  it("namespaces the override key per vendor", () => {
    expect(engineCommandKey("claude")).toBe("engineCommand.claude")
    expect(engineCommandKey("codex")).toBe("engineCommand.codex")
  })
})

describe("engineNameKey", () => {
  it("namespaces the display-name key per vendor, parallel to the command key", () => {
    expect(engineNameKey("claude")).toBe("engineName.claude")
    expect(engineNameKey("copilot")).toBe("engineName.copilot")
  })
})
