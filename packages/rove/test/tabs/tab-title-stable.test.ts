import { foregroundEngineIn, parsePsSnapshot } from "@sma1lboy/rove-core/engine/session/foreground.ts"
import { conversationTitle, tabTitle, tabTitleStable } from "@sma1lboy/rove-core/tabs/terminal-tab-split.ts"
import type { TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { describe, expect, it } from "vitest"

const engineTab = (over: Partial<TerminalTab> = {}): TerminalTab =>
  ({ kind: "engine", id: "tab-1", title: null, ordinal: 1, ...over }) as TerminalTab

describe("tabTitleStable", () => {
  it("keeps the recorded conversation name", () => {
    const tab = engineTab({ lastTitle: "修复Settings页面输入焦点和前缀键问题", liveVendor: "claude" })
    expect(tabTitleStable(tab, "claude", "claude")).toBe("修复Settings页面输入焦点和前缀键问题 1")
  })

  it("strips a status prefix left in an older recording", () => {
    const tab = engineTab({ lastTitle: "⠂ 多Agent协作技巧分享", liveVendor: "claude" })
    expect(tabTitleStable(tab, "claude", "claude")).toBe("多Agent协作技巧分享 1")
  })

  it("also heals codex's spinner frame", () => {
    const tab = engineTab({ lastTitle: "⠹ add the ruler", vendor: "codex", liveVendor: "codex" })
    expect(tabTitleStable(tab, "codex", "codex")).toBe("add the ruler 1")
  })

  it("falls through when the recording was only decoration", () => {
    expect(tabTitleStable(engineTab({ lastTitle: "✳", liveVendor: "claude" }), "claude", "claude")).toBe("claude 1")
    const withAuto = engineTab({ lastTitle: "✳", autoTitle: "wire up the digest verb", liveVendor: "claude" })
    expect(tabTitleStable(withAuto, "claude", "claude")).toBe("wire up the digest verb")
  })

  it("heals a wrapper vendor's title too", () => {
    const tab = engineTab({ id: "tab-2", ordinal: 2, vendor: "claudecpa", lastTitle: "⠂ 多Agent协作技巧分享" })
    expect(tabTitleStable(tab, "claudecpa" as never, "claudecpa" as never)).toBe("多Agent协作技巧分享 2")
    expect(tabTitleStable(tab, "claude", "claude")).toBe("多Agent协作技巧分享 2")
  })

  it("keeps a manual rename — that is the user's name, not the engine's", () => {
    const tab = engineTab({ title: "my tab", lastTitle: "⠐ working" })
    expect(tabTitleStable(tab, "claude")).toBe("my tab")
  })

  it("leaves engines that do not own their title alone (a real process name)", () => {
    const tab = engineTab({ lastTitle: "copilot-run", vendor: "copilot" })
    expect(tabTitleStable(tab, "copilot")).toBe(tabTitle(tab, "copilot"))
    expect(tabTitleStable(tab, "copilot")).toContain("copilot-run")
  })

  it("keeps a non-engine tab's process name when nothing claims status", () => {
    const tab = { kind: "command", id: "tab-3", title: null, ordinal: 3, lastTitle: "vim" } as TerminalTab
    expect(tabTitleStable(tab, "claude")).toBe("vim 3")
  })

  it("a confirmed-dead engine tab is a shell — no pin, no frozen status", () => {
    const tab = engineTab({ vendor: "codex", lastTitle: "⠹ my thread", autoTitle: "add the ruler" })
    expect(tabTitleStable(tab, "codex", null)).toBe("add the ruler")
    const bare = engineTab({ vendor: "codex", lastTitle: "⠹ my thread" })
    expect(tabTitleStable(bare, "codex", null)).toBe("shell 1")
  })

  it("the LIVE vendor renames a tab pinned to another engine", () => {
    const tab = engineTab({ vendor: "codex", lastTitle: "⠐" })
    expect(tabTitleStable(tab, "codex", "claude")).toBe("claude 1")
  })

  it("names a shell tab after the engine running in it, not 'shell'", () => {
    const tab = {
      kind: "command",
      id: "tab-2",
      title: null,
      ordinal: 2,
      lastTitle: "⠐",
      liveVendor: "claude",
    } as unknown as TerminalTab
    expect(tabTitleStable(tab, "claude", "claude")).toBe("claude 2")
    const named = { ...tab, lastTitle: "wire up the digest verb" } as TerminalTab
    expect(tabTitleStable(named, "claude", "claude")).toBe("wire up the digest verb 2")
  })

  it("falls back to the RECORDED vendor so the status line never flashes", () => {
    const tab = {
      kind: "command",
      command: ["/bin/zsh"],
      id: "tab-1",
      title: null,
      ordinal: 1,
      lastTitle: "⠐ Refactoring the parser",
      liveVendor: "claude",
    } as unknown as TerminalTab
    expect(tabTitleStable(tab, "claude", undefined)).toBe("Refactoring the parser 1")
  })

  it("undefined liveVendor (probe can't look) keeps the engine pin", () => {
    const tab = engineTab({ vendor: "codex", lastTitle: "⠹" })
    expect(tabTitleStable(tab, "codex")).toBe("codex 1")
  })

  it("a codex thread id is not a name — the first prompt is", () => {
    const id = "01a00ee9-f0e9-7503-a11c-83b4eface0f6"
    const tab = engineTab({ vendor: "codex", lastTitle: id, autoTitle: "add a login form" })
    expect(tabTitleStable(tab, "codex", "codex")).toBe("add a login form")
    expect(tabTitleStable(tab, "codex", "codex", `⠹ ${id}`)).toBe("add a login form")
    const bare = engineTab({ vendor: "codex", lastTitle: id })
    expect(tabTitleStable(bare, "codex", "codex")).toBe("codex 1")
    expect(tabTitleStable(tab, "codex", "codex", "⠹ rework the parser")).toBe("rework the parser 1")
  })
})

describe("tabTitleStable over the real foreground walk", () => {
  const rows = parsePsSnapshot(`
100 1 /bin/zsh -l
101 100 /usr/local/bin/opencode
200 1 /bin/zsh -l
`)
  const probe = (pid: number) => foregroundEngineIn(rows, pid)?.vendor ?? null
  const tab = engineTab({ vendor: "opencode", lastTitle: "Refactor the parser" })

  it("a live contrib engine tab keeps its name instead of demoting to a shell", () => {
    expect(tabTitleStable(tab, "opencode", probe(100))).toBe("Refactor the parser 1")
  })

  it("and a contrib tab whose engine really quit still demotes", () => {
    expect(tabTitleStable(tab, "opencode", probe(200))).toBe("shell 1")
  })
})

describe("conversationTitle", () => {
  it("does not take the program path a Windows console announces for a name", () => {
    const launcher = "C:\\Users\\Ann Lee\\.rove\\bin\\rove-pty-job-a9205c6a8302.exe"
    for (const path of [launcher, "C:\\WINDOWS\\system32\\cmd.exe - node agent.js"]) {
      expect(conversationTitle(engineTab(), "claude", path)).toBeNull()
      expect(tabTitle(engineTab({ lastTitle: path }), "claude", path)).toBe("claude 1")
    }
    const said = "C:\\tool.exe crashes at start"
    expect(conversationTitle(engineTab(), "claude", said)).toBe(said)
  })

  it("prefers a rename, then the host's live title, then the recording", () => {
    const tab = engineTab({ lastTitle: "recorded", liveVendor: "claude" })
    expect(conversationTitle({ ...tab, title: "mine" }, "claude", "live")).toBe("mine")
    expect(conversationTitle(tab, "claude", "✳ live name")).toBe("live name")
    expect(conversationTitle(tab, "claude", "")).toBe("recorded")
  })

  it("is absent — not 'claude 1' — until the engine has named the session", () => {
    expect(conversationTitle(engineTab({ liveVendor: "claude" }), "claude")).toBeNull()
  })

  it("does not take the engine's own product name for a conversation name", () => {
    expect(conversationTitle(engineTab({ liveVendor: "claude" }), "claude", "✳ Claude Code")).toBeNull()
  })

  it("strips the status of the engine that wrote the title, not the one the tab was launched as", () => {
    const tab = engineTab({ vendor: "claude" })
    expect(conversationTitle(tab, "claude", "π ⠸ Resume Claude Session")).toBe("Resume Claude Session")
    expect(conversationTitle(tab, "claude", "π > Resume Claude Session")).toBe("Resume Claude Session")
  })
})
