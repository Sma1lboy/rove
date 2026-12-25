import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import type { EngineTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { Issue } from "@sma1lboy/rove-daemon/daemon/stores/issues-store.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { buildIssueChatBackgroundSpawn, buildIssueTabSpawn } from "../../src/tui/workspace/issue-chat-spawn.ts"

let tmpHome: string
let originalHome: string | undefined

beforeEach(() => {
  tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "rove-issue-spawn-"))
  originalHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = tmpHome
})

afterEach(() => {
  if (originalHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = originalHome
  fs.rmSync(tmpHome, { recursive: true, force: true })
})

const story: Issue = {
  id: 7,
  title: "Fix the flaky poll",
  status: "open",
  created: "2026-07-13",
  body: "It flakes.",
}

function build() {
  return buildIssueChatBackgroundSpawn({
    issue: story,
    taskId: "task-9",
    repoRoot: "/repo",
    worktreePath: "/repo/.wt/task-9",
    vendor: "claude",
    api: "rove api",
    shell: "/bin/zsh",
  })
}

describe("buildIssueChatBackgroundSpawn", () => {
  it("launches the engine under the task's first-tab key with the story prompt in the argv", () => {
    const spawn = build()
    expect(spawn.ptyKey).toBe("task-9::tab-1")
    expect(spawn.command.slice(0, 2)).toEqual(["/bin/zsh", "-ilc"])
    const script = spawn.command[2] ?? ""
    expect(script).toContain("Work on user story #7: Fix the flaky poll")
    expect(script).toContain("issue-update --repo . --id 7 --status done")
  })

  it("snapshot marks tab-1 spawned with the SAME session id the argv pins — a visit attaches, a restart resumes", () => {
    const spawn = build()
    const tab = spawn.tabsSnapshot.tabs[0] as EngineTab
    expect(spawn.tabsSnapshot.tabs).toHaveLength(1)
    expect(spawn.tabsSnapshot.activeId).toBe("tab-1")
    expect(tab.kind).toBe("engine")
    expect(tab.spawned).toBe(true)
    expect(tab.sessionId).toBeTruthy()
    expect(spawn.command[2]).toContain(`--session-id ${tab.sessionId}`)
  })

  it("the picked model and effort are on the command the engine starts with", () => {
    const spawn = buildIssueChatBackgroundSpawn({
      issue: story,
      taskId: "task-9",
      repoRoot: "/repo",
      worktreePath: "/repo/.wt/task-9",
      vendor: "claude",
      pins: { model: "opus", modelEffort: "high" },
      api: "rove api",
      shell: "/bin/zsh",
    })
    expect(spawn.command[2]).toContain("--model opus")
    expect(spawn.command[2]).toContain("--effort high")
  })

  it("a child of the main task launches with the project prompt, not the worktree one", () => {
    const spawn = buildIssueChatBackgroundSpawn({
      issue: story,
      taskId: "kid-1",
      repoRoot: "/repo",
      worktreePath: "/repo",
      vendor: "claude",
      api: "rove api",
      kind: "dir",
      prompt: "Work on the project checkout: story #7",
      shell: "/bin/zsh",
    })
    expect(spawn.ptyKey).toBe("kid-1::tab-1")
    expect(spawn.command[2] ?? "").toContain("Work on the project checkout: story #7")
    expect(spawn.command[2] ?? "").not.toContain("Work on user story #7: Fix the flaky poll")
  })

  it("kimi: the story prompt rides as firstMessage, never in the argv", () => {
    const spawn = buildIssueChatBackgroundSpawn({
      issue: story,
      taskId: "task-9",
      repoRoot: "/repo",
      worktreePath: "/repo/.wt/task-9",
      vendor: "kimi",
      api: "rove api",
      shell: "/bin/zsh",
    })
    expect(spawn.ptyKey).toBe("task-9::tab-1")
    expect(spawn.command[2] ?? "").not.toContain("Work on user story #7")
    expect(spawn.firstMessage).toContain("Work on user story #7: Fix the flaky poll")
    expect(spawn.firstMessage).toContain("issue-update --repo . --id 7 --status done")
    expect(spawn.engineBin).toBe("kimi")
  })

  it("kimi project-placement tab: same paste surfacing for the appended chattab", () => {
    const spawn = buildIssueTabSpawn({
      taskId: "main-1",
      repoRoot: "/repo",
      worktreePath: "/repo",
      tab: { kind: "engine", id: "tab-2", title: null, ordinal: 2, vendor: "kimi", spawned: true },
      vendor: "kimi",
      prompt: "story prompt",
      shell: "/bin/zsh",
    })
    expect(spawn.ptyKey).toBe("main-1::tab-2")
    expect(spawn.command[2] ?? "").not.toContain("story prompt")
    expect(spawn.firstMessage).toContain("story prompt")
    expect(spawn.engineBin).toBe("kimi")
  })
})
