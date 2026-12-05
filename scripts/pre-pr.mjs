#!/usr/bin/env node

import { spawn, spawnSync } from "node:child_process"
import { createWriteStream, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { CLIENTS } from "../.changeset/changelog.mjs"
import { createPrePrCache, parseTypecheckPackages } from "./pre-pr-cache.mjs"
import { WINDOWS_HARNESS, buildHeavyJobs } from "./pre-pr-suites.mjs"
import { runDualTypecheck } from "./pre-pr-typecheck.mjs"
import {
  ALWAYS,
  aiAttribution,
  bunSupportsParallel,
  formChecks,
  missingChangeset,
  packageTestCommand,
  packagesToTest,
  parseArgs,
  report,
  sdkNeedsBuild,
  stripSdkBuildPrefix,
  touchedAreas,
  untaggedChangesets,
} from "./pre-pr-checks.mjs"
import { wslDistro, wslScript } from "./pre-pr-wsl.mjs"
import { validateUiEvidence } from "./ui-evidence.mjs"
import { check as checkWebUi } from "./web-ui-gate.mjs"

export {
  aiAttribution,
  bunSupportsParallel,
  missingChangeset,
  packageTestCommand,
  packagesToTest,
  sdkNeedsBuild,
  stripSdkBuildPrefix,
  touchedAreas,
  untaggedChangesets,
}

const ROOT = fileURLToPath(new URL("..", import.meta.url))

function git(args) {
  const r = spawnSync("git", args, { cwd: ROOT, encoding: "utf8" })
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr.trim()}`)
  return r.stdout
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
}

function bashPath() {
  if (process.platform !== "win32") return "bash"
  const execPath = spawnSync("git", ["--exec-path"], { encoding: "utf8" }).stdout.trim()
  const candidate = join(dirname(dirname(dirname(execPath))), "bin", "bash.exe")
  return existsSync(candidate) ? candidate : "bash"
}

function readManifests() {
  const out = {}
  for (const dir of readdirSync(join(ROOT, "packages"))) {
    const file = join(ROOT, "packages", dir, "package.json")
    if (existsSync(file)) out[dir] = JSON.parse(readFileSync(file, "utf8"))
  }
  return out
}

const results = []
let LOGS

function record(name, ok, start, log, note = "") {
  const secs = ((Date.now() - start) / 1000).toFixed(1)
  results.push({ name, ok, secs, log })
  process.stdout.write(`${ok ? "✓" : "✗"} ${name} (${secs}s${note ? `, ${note}` : ""})\n`)
  return ok
}

function check(name, fn) {
  const start = Date.now()
  let ok
  try {
    ok = fn() !== false
  } catch (err) {
    console.error(String(err?.message ?? err))
    ok = false
  }
  return record(name, ok, start)
}

function spawnStatus(cmd, args, cwd = ROOT) {
  return new Promise((done) => {
    const child = spawn(cmd, args, { cwd, stdio: "inherit" })
    child.on("error", () => done(1))
    child.on("close", (code) => done(code ?? 1))
  })
}

function job(name, commands) {
  return async () => {
    const start = Date.now()
    const log = join(LOGS, `${name.replace(/[^\w.-]+/g, "_")}.log`)
    const out = createWriteStream(log)
    let ok = true
    for (const { cmd, args, cwd = ROOT, env } of commands) {
      out.write(`$ ${cmd} ${args.join(" ")}\n`)
      ok = await new Promise((done) => {
        const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env } })
        child.stdout.pipe(out, { end: false })
        child.stderr.pipe(out, { end: false })
        child.on("error", (err) => {
          out.write(`${err.message}\n`)
          done(false)
        })
        child.on("close", (code) => done(code === 0))
      })
      if (!ok) break
    }
    await new Promise((r) => out.end(r))
    return record(name, ok, start, log)
  }
}

function createPool(size) {
  const queue = []
  let active = 0
  let idle = null
  const next = () => {
    while (active < size && queue.length) {
      const fn = queue.shift()
      active++
      Promise.resolve()
        .then(fn)
        .finally(() => {
          active--
          next()
        })
    }
    if (active === 0 && queue.length === 0 && idle) {
      const resolveIdle = idle
      idle = null
      resolveIdle()
    }
  }
  return {
    add(fn) {
      queue.push(fn)
      next()
    },
    drain() {
      if (active === 0 && queue.length === 0) return Promise.resolve()
      return new Promise((r) => {
        idle = r
      })
    },
  }
}

async function pool(jobs, size) {
  const p = createPool(size)
  for (const fn of jobs) p.add(fn)
  await p.drain()
}

const ROVE = join(ROOT, "packages", "rove")
const HARNESS = join(ROOT, "packages", "rove-harness")
const bun = (args, cwd, env) => ({ cmd: "bun", args, cwd, env })

const harnessJob = (tests) => job("harness PTY lifecycle", [bun(["run", "test", ...tests], HARNESS)])

const heavyJobs = (touched) =>
  buildHeavyJobs({
    root: ROOT,
    touched,
    manifests: readManifests(),
    job,
    bun,
    harnessJob,
    packageTestJob,
    bashPath,
  })

const SCRIPT_TESTS = [
  "--test",
  "scripts/scan-plugins.test.mjs",
  "scripts/ui-evidence.test.mjs",
  "scripts/pre-pr.test.mjs",
  "scripts/pre-pr-cache.test.mjs",
  "scripts/pre-pr-typecheck.test.mjs",
  "scripts/web-ui-gate.test.mjs",
  "scripts/comment-gate.test.mjs",
  "scripts/next-version.test.mjs",
]

function rootScriptArgs(key, fallback) {
  const scripts = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts ?? {}
  return stripSdkBuildPrefix(scripts[key]) ?? fallback
}

async function ensureSdk() {
  if (!sdkNeedsBuild(ROOT)) return true
  return job("rove-plugin-sdk build", [bun(["--filter", "@sma1lboy/rove-plugin-sdk", "build"])])()
}

let cachedParallel = null
function canUseBunParallel() {
  if (cachedParallel === null) {
    const r = spawnSync("bun", ["--version"], { cwd: ROOT, encoding: "utf8" })
    cachedParallel = r.status === 0 && bunSupportsParallel(r.stdout)
  }
  return cachedParallel
}

function cachedJob(cache, name, kind, target, commands) {
  const key = cache?.keyFor(name, kind, target) ?? null
  if (key && cache.has(name, key)) {
    return async () => record(name, true, Date.now(), null, "cached")
  }
  const inner = job(name, commands)
  return async () => {
    const ok = await inner()
    if (key) cache.record(name, key, ok)
    return ok
  }
}

function packageTestJob(name, manifests, cache) {
  const entry = Object.entries(manifests).find(([, pkg]) => pkg?.name === name)
  const cmds = entry
    ? [bun(packageTestCommand(join(ROOT, "packages", entry[0]), entry[1], canUseBunParallel()).args, packageTestCommand(join(ROOT, "packages", entry[0]), entry[1], canUseBunParallel()).cwd ?? ROOT)]
    : [bun(["--filter", name, "test"])]
  return cachedJob(cache, `${name} tests`, "pkg-test", name, cmds)
}

function typecheckJob(typecheckArgs, manifests, cache) {
  const pkgs = parseTypecheckPackages(typecheckArgs)
  if (pkgs.length === 0) return job("typecheck", [bun(typecheckArgs)])
  const plan = cache?.enabled ? cache.typecheckPlan(pkgs) : { missed: pkgs, keys: new Map() }
  if (plan.missed.length === 0) return async () => record("typecheck", true, Date.now(), null, "cached")
  return async () => {
    const start = Date.now()
    const log = join(LOGS, "typecheck.log")
    const out = createWriteStream(log)
    const perPkg = await runDualTypecheck({
      root: ROOT,
      manifests,
      pkgs: plan.missed,
      logWriter: (text) => out.write(text),
    })
    await new Promise((r) => out.end(r))
    const allOk = perPkg.every((r) => r.ok)
    if (cache?.enabled) {
      for (const r of perPkg) cache.record(`typecheck:${r.pkgName}`, plan.keys.get(r.pkgName), r.ok)
    }
    return record("typecheck", allOk, start, log)
  }
}

function fastJobs(touched, includeAlways = true, cache = null) {
  const alwaysSet = new Set(ALWAYS)
  const manifests = readManifests()
  const pkgs = packagesToTest(touched, manifests).filter((name) => includeAlways || !alwaysSet.has(name))
  const jobs = pkgs.map((name) => packageTestJob(name, manifests, cache))
  if (includeAlways)
    jobs.unshift(
      cachedJob(cache, "rove architecture guards", "arch-guards", null, [
        bun(["x", "vitest", "run", "test/architecture"], ROVE),
      ]),
    )
  if (touchedAreas(touched).docs)
    jobs.push(job("docs site build", [bun(["run", "--filter", "@sma1lboy/rove-docs", "build"])]))
  return jobs
}

async function pluginWindowsAcceptance() {
  const evidenceClean = git(["status", "--porcelain", "--", "plugin-evidence"]).length === 0
  await job("plugin-windows acceptance", [
    bun(["packages/rove/test/behavior/plugin-process/compare.mjs"], ROOT, {
      BASE_SHA: "61c4532cc642039ce4ce3f6739d1ee35f2c58cd0",
    }),
  ])()
  if (evidenceClean) git(["checkout", "--", "plugin-evidence"])
}

function wslJob(touched, distro, jobs, full) {
  const name = basename(ROOT.replace(/[\\/]+$/, ""))
  const ref = `refs/pre-pr/${name}`
  const touchedFile = join(LOGS, "touched.txt")
  writeFileSync(touchedFile, touched.join("\n"))
  const gitDir = resolve(ROOT, git(["rev-parse", "--git-common-dir"])[0])
  git(["update-ref", ref, "HEAD"])
  const script = wslScript({ name, gitDir, ref, touchedFile, jobs, full })
  return job(`WSL ${distro}: POSIX suites`, [{ cmd: "wsl.exe", args: ["-d", distro, "-e", "bash", "-lc", script] }])
}

function skippedNotes(touched) {
  const areas = touchedAreas(touched)
  const notes = []
  if (process.platform === "win32" || spawnSync("docker", ["info"], { stdio: "ignore" }).status !== 0)
    notes.push("clean-linux-install: needs docker on Linux/macOS; runs on push to main")
  if (areas.ios) notes.push("iOS simulator suite: run it in Xcode; ios.yml runs it on push to main")
  if (areas.pluginWindows && process.platform !== "win32")
    notes.push("plugin-windows acceptance: needs Windows; run plugin-windows.yml by hand")
  return notes
}

function diffChecks(opts, range, body) {
  const changed = git(["diff", "--name-only", "--diff-filter=ACMR", range])
  const added = git(["diff", "--name-only", "--diff-filter=A", range])
  const touched = git(["diff", "--name-only", range])
  if (git(["status", "--porcelain"]).length)
    console.warn("warning: uncommitted changes are outside the diff the gates check (commit first)")

  check("changeset-cap", () => {
    if (!missingChangeset(changed, added)) return true
    console.error(
      "This branch touches packages/rove/src or packages/rove-daemon/src but adds no .changeset/*.md. Run 'bun run changeset' (or 'bun run changeset -- --empty' for tooling-only).",
    )
    return false
  })
  check("changeset client tags", () => {
    const untagged = untaggedChangesets(added, (f) => readFileSync(join(ROOT, f), "utf8"))
    if (untagged.length === 0) return true
    for (const f of untagged) console.error(`  ${f}`)
    console.error(
      `An added changeset's body must open with the clients it is for, e.g. '[web][ios] On a phone, …'. Tags: ${CLIENTS.map((c) => `[${c}]`).join(" ")}. See docs/RELEASING.md.`,
    )
    return false
  })
  check("no AI attribution", () => {
    const hits = aiAttribution(`${git(["log", "--format=%B", `origin/${opts.base}..HEAD`]).join("\n")}\n${body ?? ""}`)
    if (hits.length === 0) return true
    for (const line of hits) console.error(`  ${line.trim()}`)
    console.error(
      "AGENTS.md forbids AI attribution in commits and PR bodies. Drop the line from the PR body; for commits run",
    )
    console.error(
      `  git filter-branch -f --msg-filter "grep -viE 'co-authored-by:.*(claude|anthropic|codex|openai)|generated with \\[?claude'" origin/${opts.base}..HEAD`,
    )
    return false
  })
  const form = formChecks({
    subjects: git(["log", "--format=%s", `origin/${opts.base}..HEAD`]),
    branch: git(["rev-parse", "--abbrev-ref", "HEAD"])[0] ?? "",
    body,
    added,
    read: (f) => readFileSync(join(ROOT, f), "utf8"),
  })
  for (const [name, errors] of form) check(name, () => report(errors))
  if (!opts.quick) {
    check("ui-evidence", () => {
      if (body === null) {
        if (validateUiEvidence(touched, "").length === 0) return true
        console.error("UI source changed: pass --body-file <the PR body you will give gh pr create>.")
        return false
      }
      const errors = validateUiEvidence(touched, body)
      for (const e of errors) console.error(e)
      return errors.length === 0
    })
  }
  return touched
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  LOGS = mkdtempSync(join(tmpdir(), "rove-pre-pr-"))
  const range = `origin/${opts.base}...HEAD`
  const typecheckArgs = rootScriptArgs("typecheck", ["run", "typecheck"])
  const typecheckCmd = bun(typecheckArgs)
  const buildCmd = bun(rootScriptArgs("build", ["run", "build"]))

  if (opts.suitesOnly) {
    const touched = readFileSync(opts.touchedFile, "utf8").split("\n").filter(Boolean)
    if (await ensureSdk()) {
      if (!opts.full) await pool([job("typecheck", [typecheckCmd]), ...fastJobs(touched)], opts.jobs)
      else if (await job("build", [buildCmd])()) await pool(heavyJobs(touched), opts.jobs)
    }
    return finish()
  }

  const body = opts.bodyFile ? readFileSync(opts.bodyFile, "utf8") : null
  const distro = !opts.quick && process.platform === "win32" && opts.wsl ? wslDistro() : null
  if (!opts.quick && process.platform === "win32" && opts.wsl && !distro)
    console.warn("warning: no WSL distro found; running the POSIX suites natively (many fail on Windows)")

  const tier = opts.quick ? "quick" : opts.full ? "full" : "fast"
  process.stdout.write(`▶ ${tier} tier, gates and suites in parallel (--jobs ${opts.jobs}), logs in ${LOGS}\n`)

  const fetchPromise = opts.fetch
    ? spawnStatus("git", ["fetch", "--quiet", "origin", opts.base]).then((code) => {
        if (code !== 0) console.warn(`warning: git fetch origin ${opts.base} failed; diffing against the local ref`)
      })
    : Promise.resolve()

  if (opts.cache && !opts.full) await fetchPromise

  const manifests = readManifests()
  const cache = createPrePrCache(ROOT, manifests, opts.cache && !opts.full, opts.base)
  const p = createPool(opts.jobs)
  const sdkOk = opts.quick ? true : await ensureSdk()
  let buildPromise = null

  if (!opts.quick && sdkOk) {
    p.add(typecheckJob(typecheckArgs, manifests, cache))
    if (opts.full) {
      buildPromise = job("build", [buildCmd])()
    } else if (!distro) {
      p.add(cachedJob(cache, "rove architecture guards", "arch-guards", null, [bun(["x", "vitest", "run", "test/architecture"], ROVE)]))
      for (const name of ALWAYS) p.add(packageTestJob(name, manifests, cache))
    }
  }

  p.add(job("agent text", [{ cmd: "node", args: ["scripts/agent-text-gate.mjs"] }]))
  p.add(cachedJob(cache, "comment-free paths", "comment-gate", null, [bun(["scripts/comment-gate.mjs"])]))
  p.add(cachedJob(cache, "lint", "lint", null, [bun(["run", "lint"])]))
  if (!opts.quick) p.add(cachedJob(cache, "script tests", "script-tests", null, [{ cmd: "node", args: SCRIPT_TESTS }]))
  p.add(cachedJob(cache, "no silent catch", "no-silent-catch", null, [{ cmd: "node", args: ["scripts/no-silent-catch.mjs"] }]))
  p.add(cachedJob(cache, "changeset frontmatter", "changeset-frontmatter", null, [bun(["scripts/check-changeset.mjs"])]))

  await fetchPromise
  const touched = diffChecks(opts, range, body)
  p.add(
    job("opentui-submodule", [
      { cmd: "node", args: ["scripts/ensure-opentui-submodule.mjs", "--check", "--base", opts.base] },
    ]),
  )
  check("web ui rules", () => {
    if (!touched.some((f) => f.startsWith("packages/rove-web/src/"))) return true
    const sheets = git(["ls-tree", "-r", "--name-only", "HEAD", "--", "packages/rove-web/src/"]).filter((f) =>
      f.endsWith(".css"),
    )
    const r = spawnSync("git", ["diff", "-U0", range, "--", "packages/rove-web/src/"], {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 64 << 20,
    })
    const errors = checkWebUi(r.stdout ?? "", sheets)
    for (const e of errors) console.error(e)
    return errors.length === 0
  })
  if (!opts.quick) {
    if (touched.some((f) => /\.(tsx?|jsx?|mjs)$/.test(f))) {
      p.add(
        job("file-size-cap", [
          {
            cmd: bashPath(),
            args: ["scripts/file-size-check.sh"],
            env: { BASE_REF: opts.base, PR_BODY: body ?? "", PR_NUMBER: "", GH_TOKEN: "" },
          },
        ]),
      )
    } else {
      check("file-size-cap", () => true)
    }
    const wsl = distro ? wslJob(touched, distro, opts.jobs, opts.full)() : null
    if (!opts.full && !distro && sdkOk) {
      for (const j of fastJobs(touched, false, cache)) p.add(j)
    } else if (opts.full && sdkOk && (await buildPromise)) {
      for (const j of distro ? [harnessJob(WINDOWS_HARNESS)] : heavyJobs(touched)) p.add(j)
      if (touchedAreas(touched).pluginWindows && process.platform === "win32") p.add(pluginWindowsAcceptance)
    }
    await wsl
  }

  await p.drain()
  if (!opts.quick) {
    if (opts.full) for (const note of skippedNotes(touched)) console.log(`skip ${note}`)
    else
      console.log(
        "fast tier: unit, render, behavior, visual and the cross-OS suites run on main's batch and before release (--full runs them here)",
      )
  }
  finish()
}

function finish() {
  const failed = results.filter((r) => !r.ok)
  for (const r of failed.filter((r) => r.log)) {
    const lines = readFileSync(r.log, "utf8").trimEnd().split("\n")
    console.log(`\n── ${r.name} (last 60 lines of ${r.log}) ──\n${lines.slice(-60).join("\n")}`)
  }
  console.log(`\npre-pr: ${results.length - failed.length}/${results.length} passed`)
  for (const r of failed) console.log(`  ✗ ${r.name}`)
  process.exit(failed.length ? 1 : 0)
}

const norm = (p) => (process.platform === "win32" ? resolve(p).toLowerCase() : resolve(p))
if (process.argv[1] && norm(process.argv[1]) === norm(fileURLToPath(import.meta.url))) await main()
