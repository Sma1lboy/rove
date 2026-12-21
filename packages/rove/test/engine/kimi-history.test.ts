import {
  type KimiHistoryDeps,
  listSessionIdsForWorktree,
  parseSessionIndex,
  transcriptPath,
} from "@sma1lboy/rove-core/engine/adapters/kimi-local/history.ts"
import { describe, expect, it } from "vitest"

const INDEX = [
  '{"sessionId":"session_a","sessionDir":"/home/.kimi-code/sessions/wd_p_1/session_a","workDir":"/wt"}',
  '{"sessionId":"session_b","sessionDir":"/home/.kimi-code/sessions/wd_p_1/session_b","workDir":"/wt"}',
  '{"sessionId":"session_c","sessionDir":"/home/.kimi-code/sessions/wd_q_2/session_c","workDir":"/other"}',
].join("\n")

function deps(index: string, mtimes: Record<string, number>): KimiHistoryDeps {
  return {
    kimiDir: () => "/home/.kimi-code",
    readFile: async (p) => (p.endsWith("session_index.jsonl") ? index : ""),
    stat: async (p) => {
      const m = mtimes[p]
      if (m === undefined) throw new Error("ENOENT")
      return { mtimeMs: m }
    },
  }
}

const wire = (id: string, dir = "wd_p_1") => `/home/.kimi-code/sessions/${dir}/${id}/agents/main/wire.jsonl`

describe("parseSessionIndex", () => {
  it("keeps complete records and skips a torn trailing line", () => {
    const entries = parseSessionIndex(`${INDEX}\n{"sessionId":"session_d","sessionD`)
    expect(entries.map((e) => e.sessionId)).toEqual(["session_a", "session_b", "session_c"])
  })

  it("skips a record missing a field rather than yielding a half entry", () => {
    expect(parseSessionIndex('{"sessionId":"x","workDir":"/wt"}')).toEqual([])
  })
})

describe("listSessionIdsForWorktree", () => {
  it("returns this worktree's sessions oldest-first by stream mtime", async () => {
    const d = deps(INDEX, { [wire("session_a")]: 200, [wire("session_b")]: 100 })
    expect(await listSessionIdsForWorktree("/wt", d)).toEqual(["session_b", "session_a"])
  })

  it("drops a session whose stream isn't on disk, and other worktrees", async () => {
    const d = deps(INDEX, { [wire("session_a")]: 1, [wire("session_c", "wd_q_2")]: 9 })
    expect(await listSessionIdsForWorktree("/wt", d)).toEqual(["session_a"])
  })
})

describe("transcriptPath", () => {
  it("names the MAIN agent's stream — sub-agents are internal fan-out", async () => {
    const d = deps(INDEX, { [wire("session_a")]: 5 })
    expect(await transcriptPath("session_a", d)).toBe(wire("session_a"))
  })

  it("returns null for an unknown id, and for an id whose file vanished", async () => {
    const d = deps(INDEX, { [wire("session_a")]: 5 })
    expect(await transcriptPath("session_zzz", d)).toBeNull()
    expect(await transcriptPath("session_b", d)).toBeNull()
  })
})

it("finds the newest Kimi activity with one index read and one stat per matching stream", async () => {
  const { latestTranscriptMtimeForWorktree } = await import("@sma1lboy/rove-core/engine/adapters/kimi-local/history.ts")
  const d = deps(INDEX, { [wire("session_a")]: 200, [wire("session_b")]: 100 })
  let reads = 0
  let stats = 0
  const counted = {
    ...d,
    readFile: async (p: string) => {
      reads++
      return d.readFile(p)
    },
    stat: async (p: string) => {
      stats++
      return d.stat(p)
    },
  }
  expect(await latestTranscriptMtimeForWorktree("/wt", counted)).toBe(200)
  expect(reads).toBe(1)
  expect(stats).toBe(2)
})
