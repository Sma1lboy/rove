import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { buildRoveFastTestJob, cloudUnitGateDecision, planRoveFastTests } from "./pre-pr-rove-tests.mjs"

function makeTree(files) {
  const dir = mkdtempSync(join(tmpdir(), "rove-unit-gate-test-"))
  for (const rel of files) {
    const abs = join(dir, rel)
    mkdirSync(join(abs, ".."), { recursive: true })
    writeFileSync(abs, "")
  }
  return dir
}

test("planRoveFastTests skips unrelated areas and render/behavior/architecture-only diffs", () => {
  const dir = makeTree([
    "docs/README.md",
    "packages/rove-web/src/components/BotChat.tsx",
    "packages/rove-ios/App.swift",
    "packages/rove/test/render/sidebar.test.tsx",
    "packages/rove/test/behavior/cli.test.ts",
    "packages/rove/test/architecture/doc-invariants.test.ts",
  ])
  try {
    assert.deepEqual(
      planRoveFastTests(
        [
          "docs/README.md",
          "packages/rove-web/src/components/BotChat.tsx",
          "packages/rove-ios/App.swift",
          "packages/rove/test/render/sidebar.test.tsx",
          "packages/rove/test/behavior/cli.test.ts",
          "packages/rove/test/architecture/doc-invariants.test.ts",
        ],
        dir,
      ),
      { mode: "none", includeSocket: false, files: [] },
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("planRoveFastTests plans related unit+socket tests for a PR like #3037", () => {
  const dir = makeTree([
    "packages/rove-core/src/lib/status-dots.ts",
    "packages/rove-daemon/src/daemon/tasks/row-status.ts",
    "packages/rove/src/lib/row-status-glyph.ts",
    "packages/rove/test/render/sidebar-row-status.test.tsx",
  ])
  try {
    assert.deepEqual(
      planRoveFastTests(
        [
          "packages/rove-core/src/lib/status-dots.ts",
          "packages/rove-daemon/src/daemon/tasks/row-status.ts",
          "packages/rove/src/lib/row-status-glyph.ts",
          "packages/rove/test/render/sidebar-row-status.test.tsx",
        ],
        dir,
      ),
      {
        mode: "related",
        includeSocket: true,
        files: [
          "../rove-core/src/lib/status-dots.ts",
          "../rove-daemon/src/daemon/tasks/row-status.ts",
          "src/lib/row-status-glyph.ts",
        ],
      },
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("planRoveFastTests runs unit-only related mode when daemon is untouched", () => {
  const dir = makeTree(["packages/rove-core/src/lib/status-dots.ts", "packages/rove/src/lib/row-status-glyph.ts"])
  try {
    assert.deepEqual(
      planRoveFastTests(["packages/rove-core/src/lib/status-dots.ts", "packages/rove/src/lib/row-status-glyph.ts"], dir),
      {
        mode: "related",
        includeSocket: false,
        files: ["../rove-core/src/lib/status-dots.ts", "src/lib/row-status-glyph.ts"],
      },
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("planRoveFastTests maps golden files, nested fixtures, API-CONTRACT.md, and skill edits to their tests", () => {
  const dir = makeTree([
    "packages/rove/test/golden/sidebar-row-state.golden.txt",
    "packages/rove/test/golden/sidebar-row-state.test.ts",
    "packages/rove/test/engine/fixtures/sample.json",
    "packages/rove/test/engine/sample.test.ts",
    "packages/rove/test/cli/api-error-codes-documented.test.ts",
    "packages/rove/test/lib/skill-install.test.ts",
    "packages/rove/test/lib/skill-refresh.test.ts",
    "packages/rove-web/src/transcript/transcript-data.ts",
  ])
  try {
    assert.deepEqual(
      planRoveFastTests(
        [
          "packages/rove/test/golden/sidebar-row-state.golden.txt",
          "packages/rove/test/engine/fixtures/sample.json",
          "docs/API-CONTRACT.md",
          ".agents/skills/rove/SKILL.md",
          "packages/rove-web/src/transcript/transcript-data.ts",
        ],
        dir,
      ),
      {
        mode: "related",
        includeSocket: false,
        files: [
          "../rove-web/src/transcript/transcript-data.ts",
          "test/cli/api-error-codes-documented.test.ts",
          "test/engine/sample.test.ts",
          "test/golden/sidebar-row-state.test.ts",
          "test/lib/skill-install.test.ts",
          "test/lib/skill-refresh.test.ts",
        ],
      },
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("planRoveFastTests falls back to full mode on test config or lockfile edits", () => {
  const dir = makeTree(["packages/rove/vitest.config.ts"])
  try {
    assert.deepEqual(planRoveFastTests(["packages/rove/vitest.config.ts"], dir), {
      mode: "full",
      includeSocket: false,
      files: [],
    })
    assert.deepEqual(planRoveFastTests(["bun.lock", "packages/rove-daemon/src/daemon/runtime/server.ts"], dir), {
      mode: "full",
      includeSocket: true,
      files: [],
    })
    assert.equal(planRoveFastTests(["patches/a@1.patch"], dir).mode, "full")
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("planRoveFastTests ignores deleted files that no longer exist on disk", () => {
  const dir = makeTree(["packages/rove/src/kept.ts"])
  try {
    assert.deepEqual(planRoveFastTests(["packages/rove/src/removed.ts", "packages/rove/src/kept.ts"], dir), {
      mode: "related",
      includeSocket: false,
      files: ["src/kept.ts"],
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("buildRoveFastTestJob wires socket env and forks pool when daemon files are touched", () => {
  const dir = makeTree(["packages/rove-daemon/src/daemon/tasks/row-status.ts"])
  try {
    let captured = null
    const cachedJob = (_cache, label, kind, target, cmds) => {
      captured = { label, kind, target, cmds }
      return () => true
    }
    const bun = (args, cwd, env) => ({ args, cwd, env })
    const job = buildRoveFastTestJob({
      root: dir,
      roveDir: join(dir, "packages", "rove"),
      touched: ["packages/rove-daemon/src/daemon/tasks/row-status.ts"],
      bun,
      cache: null,
      cachedJob,
      workers: 3,
    })
    assert.ok(job)
    assert.equal(captured.label, "rove affected unit+socket tests")
    assert.equal(captured.kind, "pkg-test")
    assert.equal(captured.target, "@sma1lboy/rove")
    assert.deepEqual(captured.cmds[0].env, { ROVE_INCLUDE_SOCKET: "1" })
    assert.ok(captured.cmds[0].args.includes("--pool"))
    assert.ok(captured.cmds[0].args.includes("forks"))
    assert.ok(captured.cmds[0].args.includes("--maxWorkers=3"))
    assert.ok(captured.cmds[0].args.includes("../rove-daemon/src/daemon/tasks/row-status.ts"))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("cloudUnitGateDecision skips web/docs/native-only PRs and triggers on rove inputs or gate edits", () => {
  assert.equal(
    cloudUnitGateDecision(["docs/README.md", "packages/rove-web/src/app.tsx", "packages/rove-ios/App.swift"]).runTests,
    false,
  )
  assert.equal(cloudUnitGateDecision(["packages/rove/test/render/sidebar.test.tsx"]).runTests, true)
  assert.equal(cloudUnitGateDecision(["packages/rove/test/behavior/tui-title.test.ts"]).runTests, true)
  assert.equal(cloudUnitGateDecision(["packages/rove-harness/pty-server.mjs"]).runTests, true)
  assert.equal(cloudUnitGateDecision(["packages/rove-daemon/src/daemon/tasks/row-status.ts"]).runTests, true)
  assert.equal(cloudUnitGateDecision(["packages/rove-web/src/transcript/transcript-data.ts"]).runTests, true)
  assert.equal(cloudUnitGateDecision(["docs/API-CONTRACT.md"]).runTests, true)
  assert.equal(cloudUnitGateDecision([".github/workflows/unit-gate.yml"]).runTests, true)
  assert.equal(cloudUnitGateDecision(["scripts/pre-pr-rove-tests.mjs"]).runTests, true)
})

test("a CLI-only diff runs the error table scan alongside its related tests", () => {
  const contract = "test/cli/api-error-codes-documented.test.ts"
  const cli = "packages/rove/src/cli/rove.ts"
  const api = "packages/rove-api/src/cli/api/review/land-review.ts"
  const dir = makeTree([`packages/rove/${contract}`, cli, api])
  try {
    for (const [source, target] of [
      [cli, "src/cli/rove.ts"],
      [api, "../rove-api/src/cli/api/review/land-review.ts"],
    ]) {
      const plan = planRoveFastTests([source], dir)
      assert.deepEqual(plan.files, [target, contract])
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
