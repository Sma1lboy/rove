import assert from "node:assert/strict"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import {
  appendDivergenceLog,
  compareTypecheckResults,
  extractDiagnosticKeys,
  runTypecheck,
} from "./pre-pr-typecheck.mjs"

test("extractDiagnosticKeys normalizes paths, deduplicates, and sorts diagnostics", () => {
  const out = [
    "src/b.ts(10,5): error TS2322: Type 'string' is not assignable to type 'number'.",
    "./src\\a.ts(2,1): error TS2304: Cannot find name 'foo'.",
    "src/b.ts(10,5): error TS2322: duplicate line",
  ].join("\n")
  assert.deepEqual(extractDiagnosticKeys(out), ["src/a.ts(2,1): TS2304", "src/b.ts(10,5): TS2322"])
})

test("compareTypecheckResults flags status mismatches and differing diagnostic sets", () => {
  const pass = { ok: true, diagnostics: [] }
  const failA = { ok: false, diagnostics: ["src/a.ts(1,1): TS2322"] }
  const failB = { ok: false, diagnostics: ["src/a.ts(1,1): TS2345"] }

  assert.equal(compareTypecheckResults("pkg", pass, pass).diverged, false)
  assert.equal(compareTypecheckResults("pkg", failA, failA).diverged, false)

  const oneRed = compareTypecheckResults("pkg", pass, failA)
  assert.equal(oneRed.diverged, true)
  assert.equal(oneRed.statusMismatch, true)
  assert.deepEqual(oneRed.tsgoOnly, ["src/a.ts(1,1): TS2322"])

  const diffErr = compareTypecheckResults("pkg", failA, failB)
  assert.equal(diffErr.diverged, true)
  assert.equal(diffErr.statusMismatch, false)
  assert.deepEqual(diffErr.tscOnly, ["src/a.ts(1,1): TS2322"])
  assert.deepEqual(diffErr.tsgoOnly, ["src/a.ts(1,1): TS2345"])
})

test("appendDivergenceLog appends structured diff entries without overwriting prior logs", () => {
  const dir = mkdtempSync(join(tmpdir(), "rove-tsgo-div-"))
  try {
    const logPath = join(dir, ".scratch", "tsgo-divergence.log")
    const tscRes = { ok: true, diagnostics: [] }
    const tsgoRes = { ok: false, diagnostics: ["src/x.ts(3,2): TS2322"] }
    const diff = compareTypecheckResults("rove-web", tscRes, tsgoRes)
    appendDivergenceLog(logPath, diff, tscRes, tsgoRes)
    appendDivergenceLog(logPath, diff, tscRes, tsgoRes)
    const content = readFileSync(logPath, "utf8")
    assert.equal(content.split("rove-web ===").length - 1, 2)
    assert.match(content, /tsgo-only:\n {2}src\/x\.ts\(3,2\): TS2322/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test(
  "pre-pr runs only tsgo; --compare goes red on an error only tsc reports",
  { skip: process.platform === "win32" },
  async () => {
    const root = mkdtempSync(join(tmpdir(), "rove-tc-"))
    try {
      const bin = join(root, "node_modules", ".bin")
      mkdirSync(bin, { recursive: true })
      mkdirSync(join(root, "packages", "a"), { recursive: true })
      writeFileSync(join(bin, "tsgo"), "#!/bin/sh\nexit 0\n")
      writeFileSync(join(bin, "tsc"), '#!/bin/sh\necho "src/a.ts(1,1): error TS2322: nope"\nexit 1\n')
      chmodSync(join(bin, "tsgo"), 0o755)
      chmodSync(join(bin, "tsc"), 0o755)
      const args = { root, manifests: { a: { name: "a" } }, pkgs: ["a"], logWriter: () => {} }
      assert.equal((await runTypecheck(args))[0].ok, true)
      const [cmp] = await runTypecheck({ ...args, compare: true })
      assert.equal(cmp.ok, false)
      assert.equal(cmp.diverged, true)
      assert.match(cmp.output, /tsc-only:\n {2}src\/a\.ts\(1,1\): TS2322/)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)
