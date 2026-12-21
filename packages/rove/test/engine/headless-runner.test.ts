import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pastedLines } from "@sma1lboy/rove-core/engine/adapters/acp-local/bridge-runner.ts"
import { parseAcpHeadlessArgs } from "@sma1lboy/rove-core/engine/adapters/acp-local/headless.ts"
import { parseAntigravitySessionModel } from "@sma1lboy/rove-core/engine/adapters/antigravity-local/history.ts"
import { buildClaudeQueryOptions } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/headless-runtime.ts"
import {
  claudeLockedModes,
  handleClaudeSystemMessage,
  parseClaudeHeadlessArgs,
  resolveClaudeModels,
} from "@sma1lboy/rove-core/engine/adapters/claude-code-local/headless.ts"
import { parseClaudeSessionModel } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history.ts"
import {
  findRunningCommandOutputFile,
  readFileTail,
} from "@sma1lboy/rove-core/engine/adapters/claude-code-local/task-output.ts"
import {
  createCodexNotifier,
  parseCodexHeadlessArgs,
} from "@sma1lboy/rove-core/engine/adapters/codex-local/headless.ts"
import { parseCodexSessionModel } from "@sma1lboy/rove-core/engine/adapters/codex-local/history.ts"
import { engineSpec } from "@sma1lboy/rove-core/engine/core/engine-spec.ts"
import { headlessEngineIds } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { askPick } from "@sma1lboy/rove-core/engine/headless/host.ts"
import { isBotHome, keepMode, keptMode, modeToRestore } from "@sma1lboy/rove-core/engine/headless/kept-mode.ts"
import { typedInput } from "@sma1lboy/rove-core/engine/headless/typed-input.ts"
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

  it("echoes a bracketed paste once, whole, even split across chunks", () => {
    const echoed: string[] = []
    const feed = typedInput({ line: () => {}, interrupt: () => {}, cycle: () => {}, echo: (text) => echoed.push(text) })
    feed("\x1b[200~first line\nsec")
    feed("ond line\x1b[201~\r")
    expect(echoed).toEqual(["first line\nsecond line"])
  })

  it("keeps a peer header and its body one message when the paste arrives without brackets", () => {
    const { seen, feed } = typing()
    feed("[ROVE PEER] from task A (reply: `rove api send --task-id A`)\n\nsucceeded: merged\nsecond line")
    feed("\r")
    expect(seen).toEqual([
      "line:[ROVE PEER] from task A (reply: `rove api send --task-id A`)\n\nsucceeded: merged\nsecond line",
    ])
  })

  it("joins the lines readline cuts a pasted message into, for the ACP runner", () => {
    const seen: string[] = []
    const pasted = pastedLines((text) => seen.push(text))
    pasted.key("paste-start")
    for (const line of ["[ROVE PEER] from task A", "", "body one"]) pasted.line(line)
    pasted.key("paste-end")
    pasted.line("body two")
    pasted.line("typed later")
    expect(seen).toEqual(["[ROVE PEER] from task A\n\nbody one\nbody two", "typed later"])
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

  it("a Claude session can go back to bypass only when it was started with permissions skipped", () => {
    expect(claudeLockedModes("bypassPermissions")).toEqual([])
    expect(claudeLockedModes("plan")).toEqual(["bypassPermissions"])
    expect(claudeLockedModes(undefined)).toEqual(["bypassPermissions"])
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

    expect(resolveClaudeModels(raw, null, false).resolved).toBe("claude-opus-5-5")
    const resumed = resolveClaudeModels(raw, null, false, true)
    expect(resumed.resolved).toBeUndefined()
    expect(resumed.models.map((m) => m.id)).toEqual(["claude-opus-5-5", "claude-sonnet-5-5"])
    expect(resolveClaudeModels(raw, "sonnet", false, true).resolved).toBe("claude-sonnet-5-5")
    const alias = resolveClaudeModels(raw, null, false, true)
    expect(alias.unrecognized).toBeUndefined()
    expect(alias.fallback).toBeUndefined()
  })

  it("extracts the latest real session model from Claude, Codex, and Antigravity transcripts", () => {
    const claudeRaw = [
      JSON.stringify({ type: "system", subtype: "init", model: "claude-sonnet-5-5" }),
      JSON.stringify({ type: "assistant", message: { role: "assistant", model: "claude-opus-5-5", content: [] } }),
      JSON.stringify({ type: "assistant", isApiErrorMessage: true, message: { model: "claude-haiku-5-5" } }),
      JSON.stringify({ type: "assistant", message: { role: "assistant", model: "<synthetic>", content: [] } }),
    ].join("\n")
    expect(parseClaudeSessionModel(claudeRaw)).toBe("claude-opus-5-5")
    expect(
      parseClaudeSessionModel(JSON.stringify({ type: "system", subtype: "init", model: "claude-fable-5-2" })),
    ).toBe("claude-fable-5-2")
    expect(parseClaudeSessionModel('{"type":"user","message":{"role":"user","content":"hi"}}')).toBeNull()

    const codexRaw = [
      JSON.stringify({ type: "turn_context", payload: { turn_id: "t1", model: "gpt-5.5" } }),
      JSON.stringify({ type: "turn_context", payload: { turn_id: "t2", model: "gpt-5.6-luna" } }),
    ].join("\n")
    expect(parseCodexSessionModel(codexRaw)).toBe("gpt-5.6-luna")
    expect(parseCodexSessionModel('{"type":"session_meta","payload":{"id":"s1"}}')).toBeNull()

    const agyRaw = [
      JSON.stringify({ type: "USER_INPUT", content: "hi" }),
      JSON.stringify({ type: "PLANNER_RESPONSE", model: "gemini-4-neon-medium", content: "a" }),
      JSON.stringify({ type: "PLANNER_RESPONSE", model: "gemini-4-neon-high", content: "b" }),
    ].join("\n")
    expect(parseAntigravitySessionModel(agyRaw)).toBe("gemini-4-neon-high")
    expect(parseAntigravitySessionModel('{"type":"USER_INPUT","content":"hi"}')).toBeNull()
  })

  it("turns Claude status/compact_boundary system events into compacting and compacted host calls", () => {
    const events: string[] = []
    const host = {
      session: (id: string) => events.push(`session:${id}`),
      update: (patch: Record<string, unknown>) => events.push(`update:${JSON.stringify(patch)}`),
      compacting: (active: boolean) => events.push(`compacting:${active}`),
      compacted: () => events.push("compacted"),
      note: (text: string) => events.push(`note:${text}`),
    }
    handleClaudeSystemMessage({ subtype: "status", status: "compacting" }, host)
    handleClaudeSystemMessage({ subtype: "status", status: null, compact_result: "success" }, host)
    handleClaudeSystemMessage({ subtype: "compact_boundary" }, host)
    handleClaudeSystemMessage(
      { subtype: "status", status: null, compact_result: "failed", compact_error: "context empty" },
      host,
    )
    expect(events).toEqual([
      "compacting:true",
      "compacting:false",
      "compacted",
      "compacting:false",
      "note:compaction failed: context empty",
    ])
  })

  it("a bot's Claude resume is confirmed by the session the engine reports when it starts, before any prompt", () => {
    const seen: string[] = []
    const host = {
      session: (id: string) => seen.push(id),
      update: () => {},
      compacting: () => {},
      compacted: () => {},
      note: () => {},
    }
    handleClaudeSystemMessage({ subtype: "hook_started", hook_event: "PreToolUse", session_id: "other" }, host)
    handleClaudeSystemMessage({ subtype: "hook_started", hook_event: "SessionStart", session_id: "real-id" }, host)
    expect(seen).toEqual(["real-id"])
    const options = (confirmResume: boolean, compactWindow: number | null) =>
      buildClaudeQueryOptions({
        args: parseClaudeHeadlessArgs(["--resume", "real-id"]),
        host: { cwd: "/tmp", note: () => {} } as never,
        executable: "claude",
        canUseTool: async () => ({ behavior: "deny", message: "" }),
        endpoint: {},
        compactWindow,
        confirmResume,
      }).settings
    expect(options(true, 200000)).toEqual({
      autoCompactWindow: 200000,
      hooks: { SessionStart: [{ hooks: [{ type: "command", command: "exit 0" }] }] },
    })
    expect(options(false, null)).toBeUndefined()
  })

  it("turns Codex contextCompaction notifications into compacting and compacted host calls without duplicating", () => {
    const events: string[] = []
    const host = {
      turnStart: () => events.push("turnStart"),
      stream: () => {},
      tool: (label: string | null) => events.push(`tool:${label}`),
      settle: () => {},
      turnEnd: () => events.push("turnEnd"),
      note: () => {},
      compacting: (active: boolean) => events.push(`compacting:${active}`),
      compacted: () => events.push("compacted"),
    }
    const notify = createCodexNotifier(host)
    notify("item/started", { item: { type: "contextCompaction", id: "c1" } })
    notify("item/completed", { item: { type: "contextCompaction", id: "c1" } })
    notify("thread/compacted", {})
    notify("item/started", { item: { type: "contextCompaction", id: "c2" } })
    notify("thread/compacted", {})
    expect(events).toEqual(["compacting:true", "compacted", "compacting:true", "compacted"])
  })

  it("passes a running Codex command's output on as it prints, and starts over for the next command", () => {
    const seen: string[] = []
    const noop = () => {}
    const notify = createCodexNotifier({
      turnStart: noop,
      stream: noop,
      tool: noop,
      settle: noop,
      turnEnd: noop,
      note: noop,
      compacting: noop,
      compacted: noop,
      output: (text) => seen.push(text),
    })
    notify("item/started", { item: { type: "commandExecution", id: "e1", command: "make" } })
    notify("item/commandExecution/outputDelta", { itemId: "e1", delta: "one\n" })
    notify("item/started", { item: { type: "reasoning", id: "r1" } })
    notify("item/commandExecution/outputDelta", { itemId: "e1", delta: "two\n" })
    notify("item/started", { item: { type: "commandExecution", id: "e2", command: "make test" } })
    notify("item/commandExecution/outputDelta", { itemId: "e2", delta: "three\n" })
    expect(seen).toEqual(["one\n", "one\ntwo\n", "three\n"])
  })

  it("finds the file a running Claude command prints to and reads its last lines", () => {
    const root = mkdtempSync(join(tmpdir(), "claude-tmp-"))
    const tasks = join(root, "-some-cwd", "S-1", "tasks")
    mkdirSync(tasks, { recursive: true })
    writeFileSync(join(tasks, "b1.output"), `${"x".repeat(5000)}\nlast line\n`)
    const path = findRunningCommandOutputFile("S-1", "b1", root)
    expect(path).toBe(join(tasks, "b1.output"))
    expect(readFileTail(path as string)?.endsWith("\nlast line\n")).toBe(true)
    expect(readFileTail(path as string)?.length).toBe(4000)
    expect(findRunningCommandOutputFile("S-1", "gone", root)).toBeNull()
    expect(readFileTail(join(tasks, "gone.output"))).toBeNull()
  })
})

describe("the permission mode an owner chose for a session", () => {
  const modes = ["default", "acceptEdits", "auto", "plan", "bypassPermissions"] as const

  it("comes back after a restart that launches without prompts, and is never looser than the launch", () => {
    expect(modeToRestore("default", "bypassPermissions", modes)).toBe("default")
    expect(modeToRestore("plan", "bypassPermissions", modes)).toBe("plan")
    expect(modeToRestore("bypassPermissions", "bypassPermissions", modes)).toBeNull()
    expect(modeToRestore(null, "bypassPermissions", modes)).toBeNull()
    for (const started of ["default", "acceptEdits", "auto", "plan", null] as const)
      for (const kept of [...modes, "unreadable"] as const) expect(modeToRestore(kept, started, modes)).toBeNull()
  })

  it("asks before each step when the choice is damaged or the engine lacks it, and refuses when it cannot", () => {
    expect(modeToRestore("unreadable", "bypassPermissions", modes)).toBe("default")
    expect(modeToRestore("plan", "bypassPermissions", ["default", "auto", "bypassPermissions"])).toBe("default")
    expect(modeToRestore("plan", "bypassPermissions", ["auto", "bypassPermissions"])).toBe("refuse")
    expect(modeToRestore("unreadable", "bypassPermissions", ["bypassPermissions"])).toBe("refuse")
  })

  it("is read back as written, as nothing when never chosen, and as damaged otherwise", () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-mode-"))
    const path = join(dir, "live", "T.tab-1.mode")
    expect(keptMode(path)).toBeNull()
    keepMode(path, "default")
    expect(keptMode(path)).toBe("default")
    writeFileSync(path, "def")
    expect(keptMode(path)).toBe("unreadable")
    keepMode(path, "bypassPermissions", true)
    expect(modeToRestore(keptMode(path), "bypassPermissions", modes)).toBe("default")
    keepMode(path, "bypassPermissions")
    expect(modeToRestore(keptMode(path), "bypassPermissions", modes)).toBeNull()
    const blocked = join(dir, "live", "U.tab-1.mode")
    mkdirSync(blocked)
    expect(keptMode(blocked)).toBe("unreadable")
    expect(() => keepMode(blocked, "default")).toThrow()
  })
})

describe("which sessions keep a chosen permission mode", () => {
  it("is a bot's home folder, not a worktree, a repo or a folder inside a bot's home", () => {
    const bots = mkdtempSync(join(tmpdir(), "rove-bots-"))
    mkdirSync(join(bots, "scout", "notes"), { recursive: true })
    expect(isBotHome(join(bots, "scout"), bots)).toBe(true)
    expect(isBotHome(join(bots, "scout", "notes"), bots)).toBe(false)
    expect(isBotHome(tmpdir(), bots)).toBe(false)
    expect(isBotHome(bots, bots)).toBe(false)
  })
})
