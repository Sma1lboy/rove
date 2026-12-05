#!/usr/bin/env node

import { spawn, spawnSync } from "node:child_process"
import { createWriteStream, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { CLIENTS } from "../.changeset/changelog.mjs"
import {
  ALWAYS,
  aiAttribution,
  missingChangeset,
  packagesToTest,
  parseArgs,
  sdkNeedsBuild,
  stripSdkBuildPrefix,
  touchedAreas,
  untaggedChangesets,
} from "./pre-pr-checks.mjs"
import { wslDistro, wslScript } from "./pre-pr-wsl.mjs"
import { validateUiEvidence } from "./ui-evidence.mjs"

export {
  aiAttribution,
  missingChangeset,
  packagesToTest,
  sdkNeedsBuild,
  stripSdkBuildPrefix,
  touchedAreas,
  untaggedChangesets,
}

const ROOT = fileURLToPath(new URL("..", import.meta.url))

<<<<<<< HEAD
const DEDICATED = new Set(["@sma1lboy/rove", "rove-harness"])
const ALWAYS = ["rove-bridge", "rove-weixin", "rove-lark"]

export function missingChangeset(changedFiles, addedFiles) {
  const userFacing = changedFiles.some(
    (f) => /^packages\/(rove|rove-core|rove-client|rove-api|rove-daemon)\/src\//.test(f) || f === "vendor/opentui",
  )
  const added = addedFiles.some((f) => /^\.changeset\/[^/]+\.md$/.test(f) && !f.endsWith("README.md"))
  return userFacing && !added
}

export function untaggedChangesets(addedFiles, read) {
  return addedFiles
    .filter((f) => /^\.changeset\/[^/]+\.md$/.test(f) && !f.endsWith("README.md"))
    .filter((f) => {
      const body = read(f).replace(/^---\n[\s\S]*?\n?---\n?/, "")
      return body.trim() !== "" && leadingClientTags(body) === null
    })
}

export function packagesToTest(files, manifests) {
  const dirs = new Set(files.map((f) => f.match(/^packages\/([^/]+)\//)?.[1]).filter(Boolean))
  const names = new Set(ALWAYS)
  for (const dir of dirs) {
    const pkg = manifests[dir]
    if (pkg?.name && pkg.scripts?.test && !DEDICATED.has(pkg.name)) names.add(pkg.name)
  }
  return [...names].sort()
}

const AI_ATTRIBUTION = /co-authored-by:[^\n]*(claude|anthropic|codex|openai)|generated with \[?claude/i

export function aiAttribution(text) {
  return text.split("\n").filter((line) => AI_ATTRIBUTION.test(line))
}

export function touchedAreas(files) {
  const any = (re) => files.some((f) => re.test(f))
  return {
    docs: any(/^(docs\/|packages\/rove-docs\/|\.github\/workflows\/docs-site\.yml$)/),
    ios: any(/^(packages\/rove-ios\/|\.github\/workflows\/ios\.yml$)/),
    pluginWindows: any(
      /^(packages\/rove-daemon\/src\/plugins\/|packages\/rove-daemon\/src\/client\/detached-spawn\.ts$|packages\/rove\/test\/behavior\/plugin-process\/|packages\/rove-harness\/e2e\/plugin-windows|\.github\/workflows\/plugin-windows\.yml$)/,
    ),
  }
}

function parseArgs(argv) {
  const opts = {
    base: "main",
    bodyFile: null,
    quick: false,
    full: false,
    fetch: true,
    jobs: Math.max(4, Math.floor(availableParallelism() / 2)),
    wsl: true,
    suitesOnly: false,
    touchedFile: null,
  }
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i].split(/=(.*)/s)
    const value = () => inline ?? argv[++i]
    if (flag === "--quick") opts.quick = true
    else if (flag === "--full") opts.full = true
    else if (flag === "--no-fetch") opts.fetch = false
    else if (flag === "--no-wsl") opts.wsl = false
    else if (flag === "--suites-only") opts.suitesOnly = true
    else if (flag === "--touched-file") opts.touchedFile = value()
    else if (flag === "--base") opts.base = value()
    else if (flag === "--body-file") opts.bodyFile = value()
    else if (flag === "--jobs") opts.jobs = Math.max(1, Number(value()) || 1)
    else throw new Error(`unknown argument: ${argv[i]}`)
  }
  return opts
}

=======
>>>>>>> origin/main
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

function record(name, ok, start, log) {
  const secs = ((Date.now() - start) / 1000).toFixed(1)
  results.push({ name, ok, secs, log })
  process.stdout.write(`${ok ? "✓" : "✗"} ${name} (${secs}s)\n`)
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
const WINDOWS_HARNESS = ["test/pty-session-lifecycle.test.ts", "test/pty-sidecar-shutdown.test.mjs"]

function heavyJobs(touched) {
  const areas = touchedAreas(touched)
  const harnessTests =
    process.platform === "win32"
      ? WINDOWS_HARNESS
      : ["test/pty-session-lifecycle.test.ts", "test/pty-tree-lifecycle.test.mjs", "test/pty-sidecar-shutdown.test.mjs"]
  const renderArgs = process.platform === "linux" ? ["--platform=linux"] : []
  const renderShards = [1, 2, 3, 4].map((i) =>
    job(`render track ${i}/4`, [
      bun(["scripts/render-track.mjs", ...renderArgs, "--half=main", `--shard=${i}/4`], ROVE),
    ]),
  )
  const jobs = [
    ...renderShards,
    job("render track PTY half", [bun(["scripts/render-track.mjs", ...renderArgs, "--half=pty"], ROVE)]),
    job("rove unit tests", [
      bun(["x", "vitest", "run", "--passWithNoTests", "--minWorkers=1", "--maxWorkers=8"], ROVE),
    ]),
    ...[1, 2].map((i) =>
      job(`daemon socket ${i}/2`, [
        bun(
          [
            "x",
            "vitest",
            "run",
            "test/daemon",
            "--pool",
            "forks",
            "--minWorkers=1",
            "--maxWorkers=4",
            "--passWithNoTests",
            `--shard=${i}/2`,
          ],
          ROVE,
          {
            ROVE_INCLUDE_SOCKET: "1",
          },
        ),
      ]),
    ),
    ...[1, 2, 3].map((i) =>
      job(`behavior ${i}/3`, [
        bun(
          [
            "x",
            "vitest",
            "run",
            "test/behavior",
            "--pool",
            "forks",
            "--minWorkers=1",
            "--maxWorkers=1",
            "--retry=2",
            "--passWithNoTests",
            `--shard=${i}/3`,
          ],
          ROVE,
          {
            ROVE_INCLUDE_BEHAVIOR: "1",
          },
        ),
      ]),
    ),
    harnessJob(harnessTests),
    job("visual ground truth", [
      bun(["x", "playwright", "install", "chromium"], HARNESS),
      bun(["run", "visual"], HARNESS),
    ]),
    job("built CLI carries weixin", [bun(["packages/rove/dist/cli/rove.js", "weixin", "--help"])]),
    job("built CLI carries lark", [bun(["packages/rove/dist/cli/rove.js", "lark", "--help"])]),
    ...packagesToTest(touched, readManifests()).map((name) => job(`${name} tests`, [bun(["--filter", name, "test"])])),
  ]
  if (areas.docs) jobs.push(job("docs site build", [bun(["run", "--filter", "@sma1lboy/rove-docs", "build"])]))
  if (areas.ios)
    jobs.push(
      job("iOS color guard", [
        { cmd: bashPath(), args: ["scripts/lint-colors.sh"], cwd: join(ROOT, "packages", "rove-ios") },
      ]),
    )
  return jobs
}

const SCRIPT_TESTS = [
  "--test",
  "scripts/scan-plugins.test.mjs",
  "scripts/ui-evidence.test.mjs",
  "scripts/pre-pr.test.mjs",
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

function fastJobs(touched, includeAlways = true) {
  const alwaysSet = new Set(ALWAYS)
  const pkgs = packagesToTest(touched, readManifests()).filter((name) => includeAlways || !alwaysSet.has(name))
  const jobs = pkgs.map((name) => job(`${name} tests`, [bun(["--filter", name, "test"])]))
  if (includeAlways) jobs.unshift(job("rove architecture guards", [bun(["x", "vitest", "run", "test/architecture"], ROVE)]))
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
  const typecheckCmd = bun(rootScriptArgs("typecheck", ["run", "typecheck"]))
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

  const p = createPool(opts.jobs)
  const sdkOk = opts.quick ? true : await ensureSdk()
  let buildPromise = null

  if (!opts.quick && sdkOk) {
    p.add(job("typecheck", [typecheckCmd]))
    if (opts.full) {
      buildPromise = job("build", [buildCmd])()
    } else if (!distro) {
      p.add(job("rove architecture guards", [bun(["x", "vitest", "run", "test/architecture"], ROVE)]))
      for (const name of ALWAYS) p.add(job(`${name} tests`, [bun(["--filter", name, "test"])]))
    }
  }

  p.add(job("comment-free paths", [{ cmd: "node", args: ["scripts/comment-gate.mjs"] }]))
  p.add(job("lint", [bun(["run", "lint"])]))
  if (!opts.quick) p.add(job("script tests", [{ cmd: "node", args: SCRIPT_TESTS }]))
  p.add(job("no silent catch", [{ cmd: "node", args: ["scripts/no-silent-catch.mjs"] }]))
  p.add(job("changeset frontmatter", [bun(["scripts/check-changeset.mjs"])]))

  await fetchPromise
  const touched = diffChecks(opts, range, body)
  p.add(job("opentui-submodule", [{ cmd: "node", args: ["scripts/ensure-opentui-submodule.mjs", "--check", "--base", opts.base] }]))
  p.add(job("web ui rules", [{ cmd: "node", args: ["scripts/web-ui-gate.mjs", range] }]))
  if (!opts.quick) {
    p.add(
      job("file-size-cap", [
        {
          cmd: bashPath(),
          args: ["scripts/file-size-check.sh"],
          env: { BASE_REF: opts.base, PR_BODY: body ?? "", PR_NUMBER: "", GH_TOKEN: "" },
        },
      ]),
    )
    const wsl = distro ? wslJob(touched, distro, opts.jobs, opts.full)() : null
    if (!opts.full && !distro && sdkOk) {
      for (const j of fastJobs(touched, false)) p.add(j)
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
