import {
  engineProcessIn,
  engineUnknownIn,
  foregroundEngineIn,
  hasAncestor,
  parsePsSnapshot,
} from "@sma1lboy/rove-core/engine/session/foreground.ts"
import { PsProbeUnavailableError } from "@sma1lboy/rove-core/engine/session/process-rows.ts"
import { enginePresence } from "@sma1lboy/rove-core/engine/session/session-engine-presence.ts"
import {
  WIN_PROBE_TIMEOUT_MS,
  type WinProcessProbe,
  cohortsByConsoleHost,
  defaultWinProcessProbe,
  normalizeWindowsArgs,
  parseWinProcessList,
  repairConsoleParentage,
  winProcessSnapshot,
} from "@sma1lboy/rove-core/engine/session/win-process-snapshot.ts"
import { describe, expect, it } from "vitest"

const CIM = [
  '9052 35316 "C:\\Program Files\\nodejs\\node.EXE" C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\@sma1lboy\\rove\\dist\\cli\\pty-host-node.mjs',
  "39308 9052 \"C:\\Program Files\\Git\\bin\\bash.exe\" -ilc \"export ROVE_TASK_ID='01M1V7' ROVE_TAB_ID='tab-1' claude --resume 151c2514\"",
  "27272 39308 \"C:\\Program Files\\Git\\bin\\..\\usr\\bin\\bash.exe\" -ilc \"export ROVE_TASK_ID='01M1V7' ROVE_TAB_ID='tab-1' claude --resume 151c2514\"",
  '39384 37192 "C:\\Program Files\\Git\\usr\\bin\\sh.exe" /c/Users/me/AppData/Roaming/npm/claude --dangerously-skip-permissions --resume 151c2514',
  "19252 39384 C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe --dangerously-skip-permissions --resume 151c2514",
  "4 0 System",
].join("\n")

const COHORT_39308 = [19252, 39384, 27272, 39308]

describe("normalizeWindowsArgs", () => {
  it("unwraps a quoted argv[0] to its basename, so the walk sees the executable", () => {
    expect(normalizeWindowsArgs('"C:\\Program Files\\Git\\usr\\bin\\sh.exe" /c/npm/claude --resume x')).toBe(
      "sh.exe /c/npm/claude --resume x",
    )
  })
})

describe("parseWinProcessList", () => {
  const rows = parseWinProcessList(CIM)

  it("reads pid, ppid and a walkable command line off each CIM line", () => {
    expect(rows).toHaveLength(6)
    expect(rows.find((r) => r.pid === 39384)).toEqual({
      pid: 39384,
      ppid: 37192,
      args: "sh.exe /c/Users/me/AppData/Roaming/npm/claude --dangerously-skip-permissions --resume 151c2514",
    })
  })

  it("keeps rows whose only text is a process Name (no readable CommandLine)", () => {
    expect(rows.find((r) => r.pid === 4)).toEqual({ pid: 4, ppid: 0, args: "System" })
  })

  it("skips lines that are not a process row", () => {
    expect(parseWinProcessList("\n\nnot a row\n123 456 ok\n")).toEqual([{ pid: 123, ppid: 456, args: "ok" }])
  })
})

describe("repairConsoleParentage (the npm shim's cmd.exe took the chain with it)", () => {
  const raw = parseWinProcessList(CIM)

  it("cannot reach the engine before the repair — the bug, reproduced", () => {
    expect(foregroundEngineIn(raw, 39308)).toBeNull()
    expect(engineProcessIn(raw, 39308)).toBe(false)
  })

  it("reattaches the orphan to the tab's shell, and the walk finds claude", () => {
    const fixed = repairConsoleParentage(raw, new Map([[39308, COHORT_39308]]))
    expect(fixed.find((r) => r.pid === 39384)?.ppid).toBe(39308)
    expect(foregroundEngineIn(fixed, 39308)?.vendor).toBe("claude")
    expect(engineProcessIn(fixed, 39308)).toBe(true)
  })

  it("keeps a member whose parent is also on the console, so depth survives", () => {
    const fixed = repairConsoleParentage(raw, new Map([[39308, COHORT_39308]]))
    expect(fixed.find((r) => r.pid === 19252)?.ppid).toBe(39384)
    expect(fixed.find((r) => r.pid === 27272)?.ppid).toBe(39308)
  })

  it("never reparents the shell itself, whose parent is the PTY host", () => {
    const fixed = repairConsoleParentage(raw, new Map([[39308, COHORT_39308]]))
    expect(fixed.find((r) => r.pid === 39308)?.ppid).toBe(9052)
  })

  it("leaves an anchor alone when its console could not be read", () => {
    expect(repairConsoleParentage(raw, new Map([[39308, null]]))).toEqual(raw)
  })
})

const CIM_CLI = [
  '5664 26696 "C:\\Program Files\\nodejs\\node.EXE" C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\@sma1lboy\\rove\\dist\\cli\\pty-host-node.mjs',
  "31768 5664 \"C:\\Program Files\\Git\\bin\\bash.exe\" -ilc \"export ROVE_TASK_ID='01M1V8' ROVE_TAB_ID='tab-4' claude\"",
  '30956 26980 "C:\\Program Files\\Git\\usr\\bin\\sh.exe" /c/Users/me/AppData/Roaming/npm/claude --dangerously-skip-permissions',
  "31188 30956 C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe --dangerously-skip-permissions",
  '7504 31188 "C:\\Program Files\\Git\\bin\\bash.exe" -c "source /c/Users/me/.claude/shell-snapshots/snapshot-bash-1.sh"',
  '20368 7504 "C:\\Program Files\\Git\\bin\\..\\usr\\bin\\bash.exe" -c "source /c/Users/me/.claude/shell-snapshots/snapshot-bash-1.sh"',
  '24956 20368 "C:\\Program Files\\Git\\bin\\..\\usr\\bin\\bash.exe" -c "source /c/Users/me/.claude/shell-snapshots/snapshot-bash-1.sh"',
  '12504 32224 "C:\\Program Files\\Git\\usr\\bin\\sh.exe" /c/Users/me/AppData/Roaming/npm/rove api add --repo . --title x',
  '19248 12504 "C:\\Program Files\\nodejs\\node.exe" C:\\Users\\me\\AppData\\Roaming\\npm/node_modules/@sma1lboy/rove/dist/cli/rove.js api add --repo . --title x',
  "29612 19248 C:\\Users\\me\\.bun\\bin\\bun.exe C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\@sma1lboy\\rove\\dist\\cli\\rove-run.js api add --repo . --title x",
].join("\n")

const TAB_31768 = [31188, 30956, 31768]
const CLI_29612 = [29612, 12504, 24956, 19248, 20368]

describe("repairConsoleParentage anchored on the CLI itself (Git-Bash's fork exec'd the npm sh shim and died)", () => {
  const raw = parseWinProcessList(CIM_CLI)
  const both = new Map([
    [31768, TAB_31768],
    [29612, CLI_29612],
  ])

  it("cannot reach the tab's shell from the CLI before the repair — the bug, reproduced", () => {
    expect(hasAncestor(raw, 29612, 31768)).toBe(false)
  })

  it("the tab-shell repair alone is not enough: the break is on the CLI's side of the engine", () => {
    const fixed = repairConsoleParentage(raw, new Map([[31768, TAB_31768]]))
    expect(hasAncestor(fixed, 31188, 31768)).toBe(true)
    expect(hasAncestor(fixed, 29612, 31768)).toBe(false)
  })

  it("re-attaches the orphaned sh.exe to the CLI console's root, and the walk reaches the shell", () => {
    const fixed = repairConsoleParentage(raw, both)
    expect(fixed.find((r) => r.pid === 12504)?.ppid).toBe(20368)
    expect(hasAncestor(fixed, 29612, 31768)).toBe(true)
  })

  it("never reparents onto a leaf anchor, so the CLI keeps its real parent and no cycle forms", () => {
    const fixed = repairConsoleParentage(raw, both)
    expect(fixed.find((r) => r.pid === 29612)?.ppid).toBe(19248)
    expect(fixed.find((r) => r.pid === 19248)?.ppid).toBe(12504)
  })

  it("prefers the older of two members with alive off-console parents, by row order", () => {
    const younger = '40000 31188 "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -Command x'
    const rows = parseWinProcessList(`${CIM_CLI}\n${younger}`)
    const fixed = repairConsoleParentage(rows, new Map([[29612, [...CLI_29612, 40000]]]))
    expect(fixed.find((r) => r.pid === 12504)?.ppid).toBe(20368)
    expect(fixed.find((r) => r.pid === 40000)?.ppid).toBe(20368)
  })

  it("falls back to the oldest orphan when no member's parent is alive", () => {
    const rows = raw.map((r) => (r.pid === 20368 ? { ...r, ppid: 777777 } : r))
    const fixed = repairConsoleParentage(rows, new Map([[29612, CLI_29612]]))
    expect(fixed.find((r) => r.pid === 12504)?.ppid).toBe(20368)
    expect(fixed.find((r) => r.pid === 20368)?.ppid).toBe(777777)
  })
})

function probe(overrides: Partial<WinProcessProbe> = {}): WinProcessProbe {
  return {
    processList: async () => CIM,
    consoleCohorts: async (anchors) => new Map(anchors.map((a) => [a, a === 39308 ? COHORT_39308 : null])),
    ...overrides,
  }
}

const CIM_OTHER_LOGON = [
  '7092 5364 "C:\\Program Files\\nodejs\\node.EXE" C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\@sma1lboy\\rove\\dist\\cli\\pty-host-node.mjs',
  "60996 7092 \\\\?\\C:\\Windows\\system32\\conhost.exe --headless --width 80 --height 24 --signal 0xbf8 --server 0xb10",
  '76556 7092 C:\\Users\\me\\.rove\\bin\\rove-pty-job-a9205c6a8302.exe "C:\\Program Files\\Git\\bin\\bash.exe" -ilc ": rove-shell-session"',
  '68044 76556 "C:\\Program Files\\Git\\bin\\bash.exe" -ilc ": rove-shell-session"',
  '74276 68044 "C:\\Program Files\\Git\\bin\\..\\usr\\bin\\bash.exe" -ilc ": rove-shell-session"',
  '62872 65732 "C:\\Program Files\\Git\\usr\\bin\\sh.exe" /c/Users/me/AppData/Roaming/npm/codex',
  '27976 62872 "C:\\Program Files\\nodejs\\node.exe" C:\\Users\\me\\AppData\\Roaming\\npm/node_modules/@openai/codex/bin/codex.js',
  "39312 7092 \\\\?\\C:\\Windows\\system32\\conhost.exe --headless --width 80 --height 24 --signal 0x5f0 --server 0x7ec",
  '58224 7092 C:\\Users\\me\\.rove\\bin\\rove-pty-job-a9205c6a8302.exe "C:\\Program Files\\Git\\usr\\bin\\bash.exe" -ilc ": rove-shell-session"',
  '33492 58224 "C:\\Program Files\\Git\\usr\\bin\\bash.exe" -ilc ": rove-shell-session"',
  '77352 34248 "C:\\Program Files\\Git\\usr\\bin\\sh.exe" /c/Users/me/AppData/Roaming/npm/claude --dangerously-skip-permissions',
  "73904 77352 C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe --dangerously-skip-permissions",
  "52272 73904 rg --ant-search-server",
].join("\n")

const CONSOLE_HOSTS = new Map([
  [7092, 22348],
  ...[76556, 68044, 74276, 62872, 27976].map((pid) => [pid, 60996] as const),
  ...[58224, 33492, 77352, 73904].map((pid) => [pid, 39312] as const),
  [52272, 0],
])

describe("winProcessSnapshot", () => {
  it("renders a repaired snapshot in the text shape every walk already parses", async () => {
    const rows = parsePsSnapshot(await winProcessSnapshot([39308], probe()))
    expect(foregroundEngineIn(rows, 39308)?.vendor).toBe("claude")
    expect(engineProcessIn(rows, 39308)).toBe(true)
  })

  it("finds the engine of a tab in another Windows logon session, whose console cannot be attached", async () => {
    const rows = parsePsSnapshot(
      await winProcessSnapshot(
        [58224, 76556],
        probe({
          processList: async () => CIM_OTHER_LOGON,
          consoleCohorts: async (anchors, pids) =>
            cohortsByConsoleHost(anchors, pids, (pid) => CONSOLE_HOSTS.get(pid) ?? null),
        }),
      ),
    )
    expect(foregroundEngineIn(rows, 58224)).toMatchObject({ vendor: "claude", pid: 77352 })
    expect(foregroundEngineIn(rows, 76556)).toMatchObject({ vendor: "codex", pid: 62872 })
  })

  it.each([
    ["cannot be read", null],
    ["is not there yet", 0],
  ])("a living tab whose console %s is unknown, and the tab beside it still shows its engine", async (_why, host) => {
    const unread = process.ppid
    const snapshot = async () =>
      winProcessSnapshot(
        [unread, 58224],
        probe({
          processList: async () => `${CIM_OTHER_LOGON}\n${unread} 7092 bash.exe`,
          consoleCohorts: async (anchors, pids) =>
            cohortsByConsoleHost(anchors, pids, (pid) => (pid === unread ? host : (CONSOLE_HOSTS.get(pid) ?? null))),
        }),
      )
    const rows = parsePsSnapshot(await snapshot())
    expect(engineUnknownIn(rows, unread)).toBe(true)
    expect(engineUnknownIn(rows, 58224)).toBe(false)
    expect(await enginePresence(unread, "claude", snapshot)).toEqual({ kind: "unknown" })
    expect(await enginePresence(58224, "claude", snapshot)).toEqual({ kind: "engine", vendor: "claude" })
  })

  it("throws rather than answering 'no engine' when the process table is empty", async () => {
    await expect(winProcessSnapshot([39308], probe({ processList: async () => "" }))).rejects.toBeInstanceOf(
      PsProbeUnavailableError,
    )
  })

  it("throws rather than answering with an unrepaired tree when the console probe fails", async () => {
    await expect(
      winProcessSnapshot([39308], probe({ consoleCohorts: async () => Promise.reject(new Error("no addon")) })),
    ).rejects.toThrow()
  })
})

describe("the Windows probe budget", () => {
  it("is wider than the POSIX one, and still fits twice in the engine readiness window", () => {
    expect(WIN_PROBE_TIMEOUT_MS).toBeGreaterThan(5_000)
    expect(WIN_PROBE_TIMEOUT_MS).toBeLessThanOrEqual(10_000)
  })

  it("shares one deadline across both children rather than giving each the full budget", async () => {
    await expect(defaultWinProcessProbe(0).processList()).rejects.toBeInstanceOf(PsProbeUnavailableError)
    await expect(defaultWinProcessProbe(0).consoleCohorts([1], [1])).rejects.toBeInstanceOf(PsProbeUnavailableError)
  })
})
