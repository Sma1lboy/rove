import { startedWithoutPrompts } from "@sma1lboy/rove-core/engine/session/skips-prompts.ts"
import { describe, expect, it } from "vitest"

describe("startedWithoutPrompts", () => {
  it.each([
    ["claude", "claude --model opus --dangerously-skip-permissions --settings {}", true],
    ["claude", "claude --permission-mode bypassPermissions", true],
    ["claude", "claude --permission-mode=bypassPermissions", true],
    ["claude", "claude --permission-mode plan", false],
    ["claude", "claude --allow-dangerously-skip-permissions", false],
    ["codex", "/opt/bin/codex resume --dangerously-bypass-approvals-and-sandbox 0199", true],
    ["codex", "codex --yolo", true],
    ["codex", "codex -a never -s workspace-write", true],
    ["codex", "codex -a on-request", false],
    ["antigravity", "agy --dangerously-skip-permissions", true],
  ] as const)("%s: %s", (vendor, argv, skips) => {
    expect(startedWithoutPrompts({ vendor, argv })).toBe(skips)
  })
})
