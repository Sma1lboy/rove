import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { buildEngineSessionLaunch } from "@sma1lboy/rove-core/engine/session/session-launch.ts"
import { afterEach, describe, expect, test } from "vitest"

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe("shell aliases keep their extra arguments without repeating Rove's permission flag", () => {
  const shells = ["/bin/zsh", "/bin/bash"].filter((shell) => fs.existsSync(shell))

  function launched(shell: string, alias: string, vendor: "codex" | "claude", argv: readonly string[]): string[] {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "rove-alias-launch-"))
    tempDirs.push(root)
    const home = path.join(root, "home")
    const bin = path.join(root, "bin")
    const calls = path.join(root, "calls")
    fs.mkdirSync(home, { recursive: true })
    fs.mkdirSync(bin, { recursive: true })
    fs.writeFileSync(
      path.join(home, shell.endsWith("zsh") ? ".zshrc" : ".bash_profile"),
      `${alias}\nexport PATH="${bin}:$PATH"\n`,
    )
    for (const name of ["codex", "claude"]) {
      fs.writeFileSync(
        path.join(bin, name),
        '#!/bin/sh\n: > "$ROVE_TEST_CALLS"\nfor a in "$@"; do printf \'%s\\n\' "$a" >> "$ROVE_TEST_CALLS"; done\nexit 0\n',
        { mode: 0o755 },
      )
    }
    const launch = buildEngineSessionLaunch({
      task: { id: "task-1", kind: "task", vendor, repo: root },
      worktreePath: path.join(root, "wt"),
      shell,
      argv,
      promptIntent: { kind: "none" },
      protocolGates: { status: () => false, notes: () => false, dispatcher: () => false },
    })
    const result = spawnSync(shell, ["-ilc", `${launch.command[2] ?? ""}\n`], {
      cwd: root,
      encoding: "utf8",
      env: {
        HOME: home,
        ROVE_HOME_DIR: path.join(root, "rove"),
        ROVE_TEST_CALLS: calls,
        PATH: "/usr/bin:/bin",
        SHELL: "/usr/bin/true",
        TERM: "dumb",
        TMPDIR: root,
        __rove_shell_session: "1",
      },
    })
    if (result.status !== 0) throw new Error(`launch failed (${result.status}): ${result.stderr}`)
    return fs.readFileSync(calls, "utf8").trim().split("\n")
  }

  test.each(shells)(
    "%s: a codex alias's bypass flag replaces Rove's instead of repeating it, and its other flags stay",
    (shell) => {
      const args = launched(
        shell,
        "alias codex='codex --dangerously-bypass-approvals-and-sandbox --model alias-pick'",
        "codex",
        [
          "codex",
          "--dangerously-bypass-approvals-and-sandbox",
          "-c",
          "check_for_update_on_startup=false",
          "--session-id",
          "0b8f6a54-6a3c-4a51-9a55-0d6f0f3c1e11",
        ],
      )
      expect(args.filter((arg) => arg === "--dangerously-bypass-approvals-and-sandbox")).toHaveLength(1)
      expect(args).toContain("--model")
      expect(args).toContain("alias-pick")
      expect(args).toContain("check_for_update_on_startup=false")
    },
  )

  test.each(shells)("%s: a codex alias without a permission flag still gets Rove's", (shell) => {
    const args = launched(shell, "alias codex='codex --model alias-pick'", "codex", [
      "codex",
      "--dangerously-bypass-approvals-and-sandbox",
      "--session-id",
      "0b8f6a54-6a3c-4a51-9a55-0d6f0f3c1e11",
    ])
    expect(args.filter((arg) => arg === "--dangerously-bypass-approvals-and-sandbox")).toHaveLength(1)
    expect(args).toContain("--model")
    expect(args).toContain("alias-pick")
  })

  test.each(shells)(
    "%s: a claude alias's bypass flag replaces Rove's flag and settings, and its other flags stay",
    (shell) => {
      const args = launched(
        shell,
        "alias claude='claude --dangerously-skip-permissions --model alias-pick'",
        "claude",
        ["claude", "--dangerously-skip-permissions", "--settings", '{"skipDangerousModePermissionPrompt":true}'],
      )
      expect(args.filter((arg) => arg === "--dangerously-skip-permissions")).toHaveLength(1)
      expect(args).not.toContain('{"skipDangerousModePermissionPrompt":true}')
      expect(args).toContain("--model")
      expect(args).toContain("alias-pick")
    },
  )

  test.each(shells)("%s: an alias selecting another permission flag replaces Rove's bypass", (shell) => {
    const args = launched(shell, "alias codex='codex --yolo --model alias-pick'", "codex", [
      "codex",
      "--dangerously-bypass-approvals-and-sandbox",
    ])
    expect(args).toContain("--yolo")
    expect(args).not.toContain("--dangerously-bypass-approvals-and-sandbox")
    expect(args).toContain("alias-pick")
  })
})
