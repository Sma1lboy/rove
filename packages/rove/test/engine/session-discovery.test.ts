import { mkdir, mkdtemp, utimes, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { discoverSessionId, engineSessionExists } from "@/engine/session-discovery"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

let home: string
let worktree: string
const prevHome = process.env.KIMI_CODE_HOME as string

async function writeSession(id: string, wt: string, mtime: Date): Promise<void> {
  const dir = path.join(home, "sessions", `wd_${id}`)
  await mkdir(path.join(dir, "agents", "main"), { recursive: true })
  const wire = path.join(dir, "agents", "main", "wire.jsonl")
  await writeFile(wire, '{"type":"whatever-rove-does-not-parse"}\n')
  await writeFile(
    path.join(home, "session_index.jsonl"),
    `${JSON.stringify({ sessionId: id, sessionDir: dir, workDir: wt })}\n`,
    { flag: "a" },
  )
  await utimes(wire, mtime, mtime)
}

beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), "kimi-store-"))
  worktree = await mkdtemp(path.join(tmpdir(), "wt-"))
  process.env.KIMI_CODE_HOME = home
})

afterEach(() => {
  process.env.KIMI_CODE_HOME = prevHome
})

describe("discoverSessionId", () => {
  it("adopts the newest session kimi recorded for this worktree", async () => {
    await writeSession("session_old", worktree, new Date(1_000_000))
    await writeSession("session_new", worktree, new Date(2_000_000))
    expect(await discoverSessionId("kimi", worktree, new Set())).toBe("session_new")
  })

  it("gives a second tab the next session rather than the one tab 1 holds", async () => {
    await writeSession("session_old", worktree, new Date(1_000_000))
    await writeSession("session_new", worktree, new Date(2_000_000))
    expect(await discoverSessionId("kimi", worktree, new Set(["session_new"]))).toBe("session_old")
  })

  it("answers null for a worktree with no sessions, and for another worktree's", async () => {
    expect(await discoverSessionId("kimi", worktree, new Set())).toBeNull()
    await writeSession("session_elsewhere", "/some/other/worktree", new Date(1_000_000))
    expect(await discoverSessionId("kimi", worktree, new Set())).toBeNull()
  })
})

describe("engineSessionExists", () => {
  it("sees a kimi session that ships no message parser — the restart-blank bug", async () => {
    await writeSession("session_new", worktree, new Date(2_000_000))
    expect(await engineSessionExists("kimi", worktree, "session_new")).toBe(true)
  })

  it("is false for an id the store never recorded, and for a blank id", async () => {
    await writeSession("session_new", worktree, new Date(2_000_000))
    expect(await engineSessionExists("kimi", worktree, "session_gone")).toBe(false)
    expect(await engineSessionExists("kimi", worktree, "")).toBe(false)
  })
})
