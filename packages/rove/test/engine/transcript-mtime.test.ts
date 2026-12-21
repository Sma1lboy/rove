import { mkdtemp, utimes, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { latestTranscriptMtimeForWorktree as claudeMtime } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history.ts"
import {
  type HistoryDeps as CodexDeps,
  findLatestRolloutForWorktree as codexFindLatest,
  latestTranscriptMtimeForWorktree as codexMtime,
} from "@sma1lboy/rove-core/engine/adapters/codex-local/history.ts"
import {
  type CopilotHistoryDeps,
  latestTranscriptMtimeForWorktree as copilotMtime,
} from "@sma1lboy/rove-core/engine/adapters/copilot-local/history.ts"
import { describe, expect, it } from "vitest"

describe("codex latestTranscriptMtimeForWorktree", () => {
  function deps(files: Record<string, { cwd: string; mtimeMs: number }>): CodexDeps {
    return {
      sessionsDir: () => "/sessions",
      readdir: async (p) => {
        if (p === "/sessions") return ["2026"]
        if (p === "/sessions/2026") return ["05"]
        if (p === "/sessions/2026/05") return ["29"]
        if (p === "/sessions/2026/05/29") return Object.keys(files)
        return []
      },
      readFile: async (p) => {
        const name = path.basename(p)
        const f = files[name]
        if (!f) throw new Error("missing")
        return JSON.stringify({ type: "session_meta", payload: { cwd: f.cwd } })
      },
      stat: async (p) => {
        const name = path.basename(p)
        return { mtimeMs: files[name]?.mtimeMs ?? 0 }
      },
    }
  }

  it("returns the newest-mtime rollout matching the worktree cwd, skipping other worktrees", async () => {
    const files = {
      "rollout-2026-05-29T01-00-00-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.jsonl": { cwd: "/wt", mtimeMs: 1000 },
      "rollout-2026-05-29T02-00-00-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb.jsonl": { cwd: "/wt", mtimeMs: 2000 },
      "rollout-2026-05-29T03-00-00-cccccccc-cccc-cccc-cccc-cccccccccccc.jsonl": { cwd: "/other", mtimeMs: 3000 },
    }
    expect(await codexMtime("/wt", deps(files))).toBe(2000)
  })

  it("returns the max mtime even when an older-by-filename rollout is the active one", async () => {
    const files = {
      "rollout-2026-05-29T01-00-00-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.jsonl": { cwd: "/wt", mtimeMs: 9000 },
      "rollout-2026-05-29T02-00-00-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb.jsonl": { cwd: "/wt", mtimeMs: 3000 },
    }
    expect(await codexMtime("/wt", deps(files))).toBe(9000)
    const found = await codexFindLatest("/wt", deps(files))
    expect(found?.mtimeMs).toBe(9000)
    expect(found?.path).toContain("rollout-2026-05-29T01-00-00-aaaaaaaa")
  })
})

describe("copilot latestTranscriptMtimeForWorktree", () => {
  function deps(sessions: Record<string, { cwd: string; eventsMtime: number }>): CopilotHistoryDeps {
    return {
      copilotDir: () => "/home/.copilot",
      readdir: async (p) => (p.endsWith("session-state") ? Object.keys(sessions) : []),
      readFile: async (p) => {
        const dir = path.basename(path.dirname(p))
        const s = sessions[dir]
        if (!s || !p.endsWith("workspace.yaml")) throw new Error("missing")
        return `id: ${dir}\ncwd: ${s.cwd}\n`
      },
      stat: async (p) => {
        const dir = path.basename(path.dirname(p))
        const s = sessions[dir]
        if (!s || !p.endsWith("events.jsonl")) throw new Error("missing")
        return { mtimeMs: s.eventsMtime }
      },
      rm: async () => {},
    }
  }

  it("returns the newest events.jsonl mtime among matching sessions", async () => {
    const sessions = {
      older: { cwd: "/wt", eventsMtime: 1000 },
      newer: { cwd: "/wt", eventsMtime: 5000 },
      other: { cwd: "/elsewhere", eventsMtime: 9000 },
    }
    expect(await copilotMtime("/wt", deps(sessions))).toBe(5000)
  })
})

describe("claude latestTranscriptMtimeForWorktree", () => {
  it("returns the newest session-file mtime for the worktree", async () => {
    const home = await mkdtemp(path.join(tmpdir(), "rove-claude-mtime-"))
    const prevHome = process.env.HOME
    process.env.HOME = home
    try {
      const worktree = "/tmp/rove-fake-wt"
      const encoded = worktree.replace(/\//g, "-")
      const projDir = path.join(home, ".claude", "projects", encoded)
      const { mkdir } = await import("node:fs/promises")
      await mkdir(projDir, { recursive: true })
      const oldFile = path.join(projDir, "old.jsonl")
      const newFile = path.join(projDir, "new.jsonl")
      await writeFile(oldFile, "{}\n")
      await writeFile(newFile, "{}\n")
      const oldTime = new Date(2026, 0, 1)
      const newTime = new Date(2026, 5, 1)
      await utimes(oldFile, oldTime, oldTime)
      await utimes(newFile, newTime, newTime)

      expect(await claudeMtime(worktree)).toBe(newTime.getTime())
      expect(await claudeMtime("/tmp/never-entered")).toBe(0)
    } finally {
      process.env.HOME = prevHome
    }
  })
})
