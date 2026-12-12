import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { distillGuards } from "@sma1lboy/rove-core/verify/distill.ts"
import {
  detectBranchCollisions,
  extractBranchManifest,
  probeBatchSpeculativeMerge,
  runSpeculativeTreeCheck,
} from "@sma1lboy/rove-core/verify/speculative.ts"
import type { OutcomeRecord } from "@sma1lboy/rove-core/verify/types.ts"
import { afterEach, describe, expect, test } from "vitest"

const dirs: string[] = []
function makeRepo(prefix = ""): string {
  const dir = mkdtempSync(join(tmpdir(), "rove-speculative-test-"))
  dirs.push(dir)
  git(dir, "init", "-q", "-b", "main")
  write(dir, "packages/web/src/shared.ts", `${prefix}export function loadMod(u: string) { return u }\n`)
  write(dir, "packages/web/src/consumer.ts", 'import { loadMod } from "./shared.ts"\nexport const x = loadMod("a")\n')
  git(dir, "add", ".")
  git(dir, "commit", "-qm", "base")
  return dir
}

function write(root: string, rel: string, content: string): void {
  const full = join(root, rel)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, content, "utf8")
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.email=test@rove.run", "-c", "user.name=Test", ...args], {
    cwd,
    encoding: "utf8",
  }).trim()
}

afterEach(() => {
  while (dirs.length > 0) {
    const d = dirs.pop()
    if (d) rmSync(d, { recursive: true, force: true })
  }
})

describe("speculative integration and semantic collision detection", () => {
  test.each(["removal", "rename"])("flags a relative import after a sibling export %s", async (change) => {
    const repo = makeRepo(change === "rename" ? "// padding\n".repeat(8192) : "")
    git(repo, "checkout", "-qb", "a")
    if (change === "rename") {
      git(repo, "mv", "packages/web/src/shared.ts", "packages/web/src/moved.ts")
      git(repo, "commit", "-qm", "rename shared without editing it")
      const diff = git(repo, "diff", "--find-renames", "main", "a")
      expect(diff).toContain("rename from packages/web/src/shared.ts")
      expect(diff).not.toContain("@@")
    } else {
      write(repo, "packages/web/src/shared.ts", "export {}\n")
      write(repo, "packages/web/src/consumer.ts", 'export const x = "a"\n')
      git(repo, "commit", "-qam", "inline the last use and remove loadMod")
    }

    git(repo, "checkout", "-qb", "b", "main")
    write(repo, "packages/web/src/new.ts", 'import { loadMod } from "./shared.ts"\nexport const y = loadMod("b")\n')
    git(repo, "add", ".")
    git(repo, "commit", "-qm", "add a new consumer of loadMod")

    const manifests = await Promise.all(
      ["a", "b"].map((branch) =>
        extractBranchManifest(repo, { taskId: branch, branch, headRef: branch, worktreePath: null }, "main"),
      ),
    )
    const { fileOverlaps, semanticCollisions } = detectBranchCollisions(manifests)
    expect(fileOverlaps).toEqual([])
    expect(semanticCollisions).toContainEqual({
      kind: "symbol_import_drift",
      tasks: ["a", "b"],
      files: ["packages/web/src/shared.ts"],
      detail: expect.stringContaining("loadMod"),
    })
  })

  test("resolves workspace subpaths and ignores unrelated events and packages", async () => {
    const repo = makeRepo()
    git(repo, "checkout", "-qb", "a")
    write(repo, "packages/web/package.json", JSON.stringify({ name: "@org/ui", exports: { "./*": "./src/*" } }))
    write(repo, "packages/web/src/shared.ts", 'export const loadMod = 1\nwindow.addEventListener("resize", noop)\n')
    write(repo, "packages/other/src/listen.ts", 'window.addEventListener("error", noop)\n')
    git(repo, "add", ".")
    git(repo, "commit", "-qm", "producer")
    git(repo, "checkout", "-qb", "b", "main")
    write(repo, "packages/web/src/new.ts", 'import {loadMod} from "@org/ui/shared.js"\nimport("./lazy")\n')
    write(repo, "packages/other/src/notes.ts", "export const note=1")
    git(repo, "add", ".")
    git(repo, "commit", "-qm", "consumer")
    const manifests = await Promise.all(
      ["a", "b"].map((branch) =>
        extractBranchManifest(repo, { taskId: branch, branch, headRef: branch, worktreePath: null }, "main"),
      ),
    )
    expect(detectBranchCollisions(manifests).semanticCollisions.map((c) => c.kind)).toEqual(["symbol_import_drift"])
  })

  test("detects zero-git-conflict semantic collisions across cleanly merging branches", async () => {
    const repo = makeRepo()

    git(repo, "checkout", "-qb", "branch-a")
    write(
      repo,
      "packages/web/src/shared.ts",
      'export function loadMod(u: string, strict: boolean) { return strict ? u : "" }\nwindow.addEventListener("vite:preloadError", () => {})\n',
    )
    git(repo, "add", ".")
    git(repo, "commit", "-qm", "branch A edits shared export and adds global listener")

    git(repo, "checkout", "-q", "main")
    git(repo, "checkout", "-qb", "branch-b")
    write(
      repo,
      "packages/web/src/theme.ts",
      'import { loadMod } from "./shared.ts"\nexport async function boot(u: string) { return await import(loadMod(u)) }\n',
    )
    git(repo, "add", ".")
    git(repo, "commit", "-qm", "branch B imports shared and uses dynamic import")

    git(repo, "checkout", "-q", "main")

    const mA = await extractBranchManifest(
      repo,
      { taskId: "task-a", branch: "branch-a", headRef: "branch-a", worktreePath: null },
      "main",
    )
    const mB = await extractBranchManifest(
      repo,
      { taskId: "task-b", branch: "branch-b", headRef: "branch-b", worktreePath: null },
      "main",
    )

    const { fileOverlaps, semanticCollisions } = detectBranchCollisions([mA, mB])
    expect(fileOverlaps).toEqual([])
    const kinds = semanticCollisions.map((c) => c.kind)
    expect(kinds).toContain("symbol_import_drift")
    expect(kinds).toContain("global_listener_vs_dynamic_load")

    const { pairs, batch } = await probeBatchSpeculativeMerge(repo, "main", [mA, mB])
    expect(pairs).toEqual([])
    expect(batch.failedTaskId).toBeNull()
    expect(batch.treeOid).toBeTruthy()

    const check = await runSpeculativeTreeCheck(
      repo,
      batch.treeOid as string,
      "test -f packages/web/src/shared.ts && test -f packages/web/src/theme.ts",
    )
    expect(check.ok).toBe(true)
    expect(check.exitCode).toBe(0)
  })

  test("reports exact conflicting files on textual merge conflicts without modifying the repo", async () => {
    const repo = makeRepo()

    git(repo, "checkout", "-qb", "branch-a")
    write(repo, "packages/web/src/shared.ts", "export function loadMod(u: string) { return u.toUpperCase() }\n")
    git(repo, "add", ".")
    git(repo, "commit", "-qm", "branch A")

    git(repo, "checkout", "-q", "main")
    git(repo, "checkout", "-qb", "branch-b")
    write(repo, "packages/web/src/shared.ts", "export function loadMod(u: string) { return u.toLowerCase() }\n")
    git(repo, "add", ".")
    git(repo, "commit", "-qm", "branch B")

    git(repo, "checkout", "-q", "main")

    const mA = await extractBranchManifest(
      repo,
      { taskId: "task-a", branch: "branch-a", headRef: "branch-a", worktreePath: null },
      "main",
    )
    const mB = await extractBranchManifest(
      repo,
      { taskId: "task-b", branch: "branch-b", headRef: "branch-b", worktreePath: null },
      "main",
    )

    const { fileOverlaps } = detectBranchCollisions([mA, mB])
    expect(fileOverlaps).toEqual([{ tasks: ["task-a", "task-b"], files: ["packages/web/src/shared.ts"] }])

    const { pairs, batch } = await probeBatchSpeculativeMerge(repo, "main", [mA, mB])
    expect(pairs[0]?.mergeable).toBe(false)
    expect(pairs[0]?.conflictingFiles).toContain("packages/web/src/shared.ts")
    expect(batch.failedTaskId).toBe("task-b")
    expect(batch.treeOid).toBeNull()
    expect(git(repo, "status", "--porcelain")).toBe("")
  })
})

describe("distillGuards", () => {
  test("clusters recurring signals, hot files, and high-block vendor pairs", () => {
    const mk = (id: string, verdict: OutcomeRecord["verdict"], signals: string[], files: string[]): OutcomeRecord => ({
      id,
      ts: new Date().toISOString(),
      taskId: id,
      repo: "/repo/rove",
      branch: `fix/${id}`,
      baseRef: "origin/main",
      writerVendor: "claude",
      verifierVendor: "codex",
      verifierModel: null,
      riskLevel: "L2",
      riskSignals: signals,
      verdict,
      findingCount: verdict === "BLOCK" ? 1 : 0,
      highMedCount: verdict === "BLOCK" ? 1 : 0,
      liveCheckCount: 0,
      findingFiles: files,
      findingTitles: verdict === "BLOCK" ? ["Missing sidecar module in build list"] : [],
      elapsedMs: 1000,
      usage: { inputTokens: 100, cachedInputTokens: 80, outputTokens: 20 },
      repairSent: false,
    })

    const out = distillGuards(
      [
        mk("t1", "BLOCK", ["packaging_or_build"], ["packages/rove/scripts/build.ts"]),
        mk("t2", "BLOCK", ["packaging_or_build"], ["packages/rove/scripts/build.ts"]),
        mk("t3", "PASS", ["cross_package"], []),
      ],
      2,
    )

    expect(out.recordsAnalyzed).toBe(3)
    expect(out.deterministicChecks).toHaveLength(1)
    expect(out.deterministicChecks[0]?.target).toBe("packaging_or_build")
    expect(out.spatioTemporalRules).toHaveLength(1)
    expect(out.spatioTemporalRules[0]?.target).toBe("packages/rove/scripts/build.ts")
    expect(out.routingCalibrations).toHaveLength(1)
    expect(out.routingCalibrations[0]?.vendorPair).toBe("claude->codex")
    expect(out.routingCalibrations[0]?.blockRate).toBeCloseTo(0.667, 2)
  })
})
