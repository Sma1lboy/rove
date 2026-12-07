import { parseAcpHeadlessArgs } from "@sma1lboy/rove-core/engine/acp-local/headless.ts"
import { parseClaudeHeadlessArgs, resolveClaudeModels } from "@sma1lboy/rove-core/engine/claude-code-local/headless.ts"
import { parseCodexHeadlessArgs } from "@sma1lboy/rove-core/engine/codex-local/headless.ts"
import { engineSpec } from "@sma1lboy/rove-core/engine/engine-spec.ts"
import { askPick, typedInput } from "@sma1lboy/rove-core/engine/headless/host.ts"
import { headlessEngineIds } from "@sma1lboy/rove-core/engine/registry.ts"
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

  it("takes only a bare number as the answer to an open question, so a message sent meanwhile is not swallowed", () => {
    const ask = { id: "a", title: "Pick", body: [], options: [{ key: "x", label: "X" }] }
    expect(askPick(ask, "1")?.key).toBe("x")
    expect(askPick(ask, "1 more thing")).toBeUndefined()
    expect(askPick(ask, "the popup is cut off")).toBeUndefined()
    expect(askPick(null, "1")).toBeUndefined()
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

  it("resumes a headless Codex conversation with the flags Rove adds", () => {
    const base = ["bun", "rove.ts", "_headless", "codex", "--dangerously-bypass-approvals-and-sandbox"]
    const argv = engineSpec("codex").sessionIdentity?.resumeArgv?.(
      [...base, "-c", "model_reasoning_effort=high", "--model", "gpt-x"],
      "T-1",
    )
    expect(argv?.slice(0, 5)).toEqual(["bun", "rove.ts", "_headless", "codex", "resume"])
    expect(parseCodexHeadlessArgs(argv?.slice(4) ?? [])).toEqual({
      resume: "T-1",
      model: "gpt-x",
      effort: "high",
      mode: "bypassPermissions",
    })
    expect(engineSpec("codex").sessionIdentity?.resumeArgv?.(["codex", "--yolo"], "T-2")).toEqual([
      "codex",
      "resume",
      "--yolo",
      "T-2",
    ])
  })

  it("an Antigravity bot resumes, picks its model and starts from the flags Rove adds", () => {
    const base = ["rove", "_headless", "antigravity", "--dangerously-skip-permissions", "--model", "gemini-4-neon-low"]
    const argv = engineSpec("antigravity").sessionIdentity?.resumeArgv?.(base, "C-1") ?? []
    expect(parseAcpHeadlessArgs([...argv.slice(3), "-i", "hello there"])).toEqual({
      resume: "C-1",
      model: "gemini-4-neon-low",
      mode: "bypassPermissions",
      prompt: "hello there",
    })
    expect(headlessEngineIds()).toEqual(expect.arrayContaining(["claude", "codex", "antigravity"]))
  })

  it("flags an unrecognized Claude model on standard Anthropic while allowing overflow and custom-endpoint models", () => {
    const raw = [
      { value: "default", resolvedModel: "claude-opus-5-5", displayName: "Default", description: "Best" },
      { value: "opus", resolvedModel: "claude-opus-5-5", displayName: "Opus 5.5", description: "Complex" },
      { value: "sonnet", resolvedModel: "claude-sonnet-5-5", displayName: "Sonnet 5.5", description: "Fast" },
      {
        value: "claude-opus-4-6",
        resolvedModel: "claude-opus-4-6",
        displayName: "Opus 4.6",
        description: "Older",
        overflow: true,
      },
      {
        value: "nonexistent-bogus-model-xyz",
        resolvedModel: "nonexistent-bogus-model-xyz",
        displayName: "nonexistent-bogus-model-xyz",
        description: "Custom model",
      },
    ]
    const bad = resolveClaudeModels(raw, "nonexistent-bogus-model-xyz", false)
    expect(bad.unrecognized).toBe("nonexistent-bogus-model-xyz")
    expect(bad.fallback).toBe("claude-opus-5-5")
    expect(bad.models.map((m) => m.id)).toEqual(["claude-opus-5-5", "claude-sonnet-5-5"])

    const older = resolveClaudeModels(raw, "claude-opus-4-6", false)
    expect(older.unrecognized).toBeUndefined()
    expect(older.resolved).toBe("claude-opus-4-6")

    const custom = resolveClaudeModels(raw, "nonexistent-bogus-model-xyz", true)
    expect(custom.unrecognized).toBeUndefined()
    expect(custom.models.map((m) => m.id)).toContain("nonexistent-bogus-model-xyz")
  })
})
