import { CONTRIB_ENGINES } from "@sma1lboy/rove-core/engine/core/contrib-engines.ts"
import { type EngineScreenManifest, classifyScreen } from "@sma1lboy/rove-core/engine/screen/screen-state.ts"
import { describe, expect, it } from "vitest"

function manifest(id: string): EngineScreenManifest {
  const found = CONTRIB_ENGINES[id]?.screenManifest
  if (!found) throw new Error(`no screen manifest for ${id}`)
  return found
}

describe("cursor screen manifest", () => {
  it("reads the folder trust question as blocked", () => {
    const screen = [
      "Cursor Agent can execute code and access files in this directory.",
      "Do you trust the contents of this directory?",
      "[a] Trust this workspace",
      "[q] Quit",
    ].join("\n")
    expect(classifyScreen(manifest("cursor"), screen)).toBe("blocked")
  })
})

describe("cline screen manifest", () => {
  const cline = manifest("cline")

  it("reads a tool-permission prompt as blocked", () => {
    expect(classifyScreen(cline, "Let Cline use this tool: read_file(src/app.ts)?")).toBe("blocked")
    expect(
      classifyScreen(cline, "[ACT MODE]\nCline wants to run a command:\n  npm run build\nExecute command?\n❯ Yes  No"),
    ).toBe("blocked")
    expect(classifyScreen(cline, "[PLAN MODE]\nUse this tool?\n❯ Yes  No")).toBe("blocked")
  })

  it("does not claim blocked on a mode banner or a dialog missing its answer", () => {
    expect(classifyScreen(cline, "[ACT MODE]\nReading src/app.ts…")).toBeNull()
    expect(classifyScreen(cline, "Execute command?\n  npm run build")).toBeNull()
  })
})

describe("kiro screen manifest", () => {
  const kiro = manifest("kiro")

  it("reads the tool-approval dialog as blocked", () => {
    const screen = [
      "Using tool: executeBash (requires approval)",
      "   ⋮ npm test",
      " ❯ Yes, single permission",
      "   Trust, always allow",
      "   No (tab to edit)",
    ].join("\n")
    expect(classifyScreen(kiro, screen)).toBe("blocked")
  })

  it("reads a subagent approval queue as blocked", () => {
    const screen = [
      "2 tool approvals pending from subagents",
      "  [a] Approve all pending",
      "  [c] Configure individually",
      "  [e] Exit (cancel subagents)",
    ].join("\n")
    expect(classifyScreen(kiro, screen)).toBe("blocked")
  })

  it("reads both working signals", () => {
    expect(classifyScreen(kiro, "Kiro is working on your request…")).toBe("working")
    expect(classifyScreen(kiro, "◑ Searching the workspace\n  esc to cancel")).toBe("working")
  })

  it("does not claim blocked on an approval banner with no options", () => {
    expect(classifyScreen(kiro, "Using tool: executeBash (requires approval)\n   ⋮ npm test")).toBeNull()
    expect(classifyScreen(kiro, "2 tool approvals pending from subagents")).toBeNull()
  })
})

describe("maki screen manifest", () => {
  const maki = manifest("maki")

  it("reads each permission-prompt shape as blocked", () => {
    expect(classifyScreen(maki, " Permission required\n Run: rm -rf build\n y allow · n deny")).toBe("blocked")
    expect(classifyScreen(maki, " Permission required\n ❯ Confirm allow")).toBe("blocked")
    expect(classifyScreen(maki, " Permission required\n enter deny · esc cancel")).toBe("blocked")
  })

  it("reads the plan-complete form as blocked", () => {
    expect(classifyScreen(maki, " Plan complete — 4 steps\n space toggle parallel · enter confirm")).toBe("blocked")
  })

  it("reads the status bar: spinner is working, bare mode label is idle", () => {
    expect(classifyScreen(maki, "assistant output\n ⠋ [BUILD] main · 12s · 3.1k")).toBe("working")
    expect(classifyScreen(maki, "assistant output\n [BUILD] main · ready")).toBe("idle")
  })

  it("never reads a streaming pane as idle", () => {
    const streaming = " [PLAN] main · ready\n ⠹ [PLAN] main · 2s"
    expect(classifyScreen(maki, streaming)).toBe("working")
  })

  it("answers null on the prompt chevron alone (dropped narrow-pane rule)", () => {
    expect(classifyScreen(maki, "assistant output\n❯ ")).toBeNull()
    expect(classifyScreen(maki, "Permission required")).toBeNull()
    expect(classifyScreen(maki, " [BUILD] main · ready\nSelect a file\n❯ ")).toBeNull()
  })
})

describe("antigravity screen manifest", () => {
  const agy = manifest("antigravity")

  it("reads a permission request as blocked", () => {
    expect(
      classifyScreen(agy, "Requesting permission for: run_command\n  $ git push --force\nDo you want to proceed?"),
    ).toBe("blocked")
    expect(classifyScreen(agy, "Requesting permission for: run_command\n ⏎ run   tab amend   e edit command")).toBe(
      "blocked",
    )
  })

  it("reads the folder-trust question as blocked", () => {
    expect(
      classifyScreen(agy, "Do you trust the contents of this project?\n\n> Yes, I trust this folder\n  No, exit"),
    ).toBe("blocked")
  })

  it("reads the spinner and the background-task counter as working", () => {
    expect(classifyScreen(agy, "⠹ Analyzing the repository")).toBe("working")
    expect(classifyScreen(agy, "❯ \n · 2 tasks running")).toBe("working")
  })

  it("reads the spinner as working whatever the status line says, cut short or not", () => {
    expect(classifyScreen(agy, "\n\n⣯  Session resets leak engine-specific configurations unexpectedly")).toBe(
      "working",
    )
    expect(classifyScreen(agy, "\n⣾  Runnin")).toBe("working")
    expect(classifyScreen(agy, "❯ ")).toBeNull()
  })

  it("does not claim blocked on a permission banner with no answer row", () => {
    expect(classifyScreen(agy, "Requesting permission for: run_command\n  $ git push --force")).toBeNull()
  })
})

describe("devin screen manifest", () => {
  const devin = manifest("devin")

  it("reads the trust prompt and a permission dialog as blocked", () => {
    expect(classifyScreen(devin, "Do you trust the authors of this directory?\n  Yes, trust this folder\n  No")).toBe(
      "blocked",
    )
    expect(classifyScreen(devin, "Run `rm -rf build`?\n  Approve once   Select   Confirm   esc cancel")).toBe("blocked")
  })

  it("reads all three working signals", () => {
    expect(classifyScreen(devin, "Running tools…\n  esc to interrupt")).toBe("working")
    expect(classifyScreen(devin, "❭ Guide Devin while it works")).toBe("working")
    expect(classifyScreen(devin, "Reading shell output\n  timeout: 30s")).toBe("working")
  })

  it("reads the welcome and live prompt footers as idle", () => {
    expect(classifyScreen(devin, "❭ Ask Devin to build features, fix bugs, or explain your code")).toBe("idle")
    expect(classifyScreen(devin, "❭ \n  context: 12%")).toBe("idle")
  })

  it("keeps blocked and working ahead of the idle footers", () => {
    expect(classifyScreen(devin, "Approve once   Select   Confirm   esc cancel\n❭ \n  context: 12%")).toBe("blocked")
    expect(classifyScreen(devin, "Running tools…\n  esc to interrupt\n❭ \n  context: 12%")).toBe("working")
  })

  it("does not claim blocked on a trust banner with no answer row", () => {
    expect(classifyScreen(devin, "Do you trust the authors of this directory?")).toBeNull()
    expect(classifyScreen(devin, "Devin CLI v2.1")).toBeNull()
  })
})

describe("qodercli screen manifest", () => {
  const qodercli = manifest("qodercli")

  it("reads each approval shape as blocked", () => {
    expect(classifyScreen(qodercli, "Waiting for user confirmation\n  [y] Yes  [n] No")).toBe("blocked")
    expect(classifyScreen(qodercli, "Awaiting approval\n  Allow / Reject")).toBe("blocked")
    expect(classifyScreen(qodercli, "Permission required")).toBe("blocked")
    expect(classifyScreen(qodercli, "Allow once or always?")).toBe("blocked")
    expect(classifyScreen(qodercli, "Shell awaiting input")).toBe("blocked")
  })

  it("reads the cancel hint and the spinner as working", () => {
    expect(classifyScreen(qodercli, "Thinking… (esc to cancel, 12s)")).toBe("working")
    expect(classifyScreen(qodercli, "⠸ Editing src/app.ts")).toBe("working")
  })

  it("does not claim blocked or working on a half-drawn screen", () => {
    expect(classifyScreen(qodercli, "Waiting for user confirmation")).toBeNull()
    expect(classifyScreen(qodercli, "Awaiting approval")).toBeNull()
    expect(classifyScreen(qodercli, "⠸")).toBeNull()
    expect(classifyScreen(qodercli, "> ")).toBeNull()
  })
})
