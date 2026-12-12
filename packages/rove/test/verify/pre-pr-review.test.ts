import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { readOutcomes } from "@sma1lboy/rove-core/verify/outcomes.ts"
import { expect, it, vi } from "vitest"
import { review, selected, writerOf } from "../../scripts/review-pr.ts"

it("keeps branch sampling stable and identifies a writer without guessing between nested clients", () => {
  expect(writerOf({ CODEX_THREAD_ID: "a", AI_AGENT: "claude-code" })).toBe("codex")
  expect(writerOf({ CODEX_THREAD_ID: "a", CLAUDECODE: "1" })).toBeUndefined()
  const branches = Array.from({ length: 100 }, (_, i) => String(i))
  expect(branches.every((b) => selected("L2", b) && !selected("L0", b))).toBe(true)
  const sample = branches.filter((b) => selected("L1", b))
  expect(sample.length).toBeGreaterThan(0)
  expect(sample.length).toBeLessThan(50)
})

it("reports a cross-engine BLOCK once per clean revision and rejects stale reviews", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rove-auto-"))
  try {
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@rove.run", ...args], {
        cwd: dir,
        encoding: "utf8",
      }).trim()
    git("init", "-q", "-b", "topic")
    git("commit", "--allow-empty", "-qm", "base")
    const base = git("rev-parse", "HEAD")
    const ledger = join(dir, ".git", "ledger")
    const run = vi.fn(async () => ({
      output: { verdict: "BLOCK" as const, summary: "bug", findings: [], rubric: [] },
      model: null,
      elapsedMs: 1,
      usage: { inputTokens: 1, outputTokens: 1, cachedInputTokens: 0 },
    }))
    const opts = { cwd: dir, writer: "codex", which: (n: string) => n, base, ledger, run }
    writeFileSync(join(dir, "a.ts"), 'window.addEventListener("error", noop)\nimport("./lib")')
    git("add", ".")
    git("commit", "-qm", "feature")
    expect(await review(opts)).toContain("BLOCK")
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ engine: "claude" }))
    expect(await review(opts)).toContain("cached")
    expect(run).toHaveBeenCalledTimes(1)
    git("commit", "--allow-empty", "-qm", "revision")
    const stale = async () => {
      git("commit", "--allow-empty", "-qm", "moved")
      return run()
    }
    expect(await review({ ...opts, run: stale })).toContain("stale")
    expect(readOutcomes({}, ledger)).toHaveLength(1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
