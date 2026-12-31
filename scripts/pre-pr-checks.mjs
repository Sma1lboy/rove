import { execFile } from "node:child_process"
import { existsSync, readdirSync, statSync } from "node:fs"
import { availableParallelism, loadavg } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import { leadingClientTags } from "../.changeset/changelog.mjs"
import { OWN_EXTERNAL_INPUTS, SOURCE_EXTERNAL_INPUTS } from "./pre-pr-cache.mjs"

const execFileAsync = promisify(execFile)

export function parseNameStatus(nameStatus) {
  const changed = []
  const added = []
  const touched = []
  for (const line of String(nameStatus ?? "").split("\n")) {
    if (!line) continue
    const parts = line.split("\t")
    const code = parts[0]?.[0] ?? ""
    const file = parts[parts.length - 1]?.trim()
    if (!file) continue
    touched.push(file)
    if (code === "A" || code === "C" || code === "M" || code === "R") changed.push(file)
    if (code === "A") added.push(file)
  }
  return { changed, added, touched }
}

export async function collectDiffState(root, base, range) {
  const gitAsync = async (args) =>
    (await execFileAsync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 << 20 })).stdout
  const [nameStatus, statusOut, logBodies, logSubjects, branchOut] = await Promise.all([
    gitAsync(["diff", "--name-status", range]),
    gitAsync(["status", "--porcelain"]),
    gitAsync(["log", "--format=%B", `origin/${base}..HEAD`]),
    gitAsync(["log", "--format=%s", `origin/${base}..HEAD`]),
    gitAsync(["rev-parse", "--abbrev-ref", "HEAD"]),
  ])
  return {
    ...parseNameStatus(nameStatus),
    dirty: statusOut.trim().length > 0,
    logBodies,
    subjects: logSubjects.split("\n").map((l) => l.trim()).filter(Boolean),
    branch: branchOut.trim(),
  }
}

export function jobsFor(cpus, load) {
  return Math.max(1, Math.round(Math.max(4, Math.floor(cpus / 2)) * (1 - load / cpus)))
}

export function parseArgs(argv) {
  const opts = {
    base: "main",
    bodyFile: null,
    quick: false,
    full: false,
    fetch: true,
    cache: true,
    jobs: jobsFor(availableParallelism(), loadavg()[0]),
    wsl: true,
    suitesOnly: false,
    touchedFile: null,
    watch: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i].split(/=(.*)/s)
    const value = () => inline ?? argv[++i]
    if (flag === "--quick") opts.quick = true
    else if (flag === "--full") opts.full = true
    else if (flag === "--no-fetch") opts.fetch = false
    else if (flag === "--no-cache") opts.cache = false
    else if (flag === "--no-wsl") opts.wsl = false
    else if (flag === "--suites-only") opts.suitesOnly = true
    else if (flag === "--watch") opts.watch = true
    else if (flag === "--touched-file") opts.touchedFile = value()
    else if (flag === "--base") opts.base = value()
    else if (flag === "--body-file") opts.bodyFile = value()
    else if (flag === "--jobs") opts.jobs = Math.max(1, Number(value()) || 1)
    else throw new Error(`unknown argument: ${argv[i]}`)
  }
  return opts
}

export const DEDICATED = new Set(["@sma1lboy/rove"])
export const ALWAYS = ["@sma1lboy/rove-client", "rove-bridge", "rove-harness", "rove-lark", "rove-web", "rove-weixin"]
const SDK_BUILD_PREFIXES = ["bun --filter @sma1lboy/rove-mod-sdk build && ", "node scripts/ensure-sdk.mjs && "]

export function missingChangeset(changedFiles, addedFiles) {
  const userFacing = changedFiles.some(
    (f) => /^packages\/(rove|rove-core|rove-client|rove-api|rove-daemon)\/src\//.test(f) || f === "vendor/opentui" || f === "vendor/relay-kit",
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
  for (const map of [SOURCE_EXTERNAL_INPUTS, OWN_EXTERNAL_INPUTS]) {
    for (const [dir, inputs] of Object.entries(map)) {
      if (files.some((f) => inputs.some((p) => f.startsWith(p)))) dirs.add(dir)
    }
  }
  const names = new Set(ALWAYS)
  for (const dir of dirs) {
    const pkg = manifests[dir]
    if (pkg?.name && pkg.scripts?.test && !DEDICATED.has(pkg.name)) names.add(pkg.name)
  }
  return [...names].sort()
}

export function unjustifiedBumps(addedFiles, read, body) {
  const stated = new Set([...(body ?? "").matchAll(/^bump: (minor|major) — \S/gm)].map((m) => m[1]))
  return addedFiles
    .filter((f) => /^\.changeset\/[^/]+\.md$/.test(f) && !f.endsWith("README.md"))
    .flatMap((f) => [...read(f).matchAll(/^"[^"]+":\s*["']?(minor|major)/gm)].map((m) => ({ file: f, bump: m[1] })))
    .filter(({ bump }) => !stated.has(bump))
}

const AI_ATTRIBUTION = /co-authored-by:[^\n]*(claude|anthropic|codex|openai)|generated with \[?claude/i

export function aiAttribution(text) {
  return text.split("\n").filter((line) => AI_ATTRIBUTION.test(line))
}

const COMMIT_SUBJECT =
  /^(\[routine\] )?(feat|fix|chore|refactor|docs|test|perf|ci|build|style|revert|parity-[a-z]+)(\([^)]+\))?!?: \S/i

export function badCommitSubjects(subjects) {
  return subjects.filter((s) => !COMMIT_SUBJECT.test(s) && !/^(Merge|Revert) /.test(s))
}

export const PR_BODY_WORD_CAP = 150

export function prBodyWords(body) {
  const prose = body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)|<img[^>]*>/g, " ")
    .replace(/\]\([^)]*\)/g, "]")
  return prose.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length
}

export function badBranchName(branch) {
  return /^(claude|codex|cursor)\//.test(branch) || (branch !== "" && branch !== "HEAD" && !branch.includes("/"))
}

export function report(errors) {
  for (const e of errors) console.error(`  ${e}`)
  return errors.length === 0
}

export function formChecks({ subjects, branch, body, added, read }) {
  const bumps = unjustifiedBumps(added, read, body)
  const words = body === null ? 0 : prBodyWords(body)
  const bad = badCommitSubjects(subjects)
  return [
    [
      "changeset bump",
      bumps.map(({ file, bump }) => `${file}: ${bump} needs 'bump: ${bump} — <who asked and why>' in the PR body`),
    ],
    [
      "commit subjects",
      bad.map((s) => `'${s}' is not '<type>: <summary>' (feat, fix, chore, refactor, docs, test, perf, ci, build)`),
    ],
    [
      "branch name",
      badBranchName(branch) ? [`'${branch}' must be '<area>/<slug>' with no agent prefix (e.g. web/usage-footer)`] : [],
    ],
    [
      "pr body length",
      words > PR_BODY_WORD_CAP
        ? [`the PR body is ${words} words outside screenshots and code blocks; the cap is ${PR_BODY_WORD_CAP}`]
        : [],
    ],
  ]
}

export function touchedAreas(files) {
  const any = (re) => files.some((f) => re.test(f))
  return {
    docs: any(/^(docs\/|packages\/rove-docs\/|\.github\/workflows\/docs-site\.yml$)/),
    uiDocs: any(/^packages\/(rove-ui|rove-ui-docs)\//),
    ios: any(/^(packages\/rove-ios\/|\.github\/workflows\/ios\.yml$)/),
    modWindows: any(
      /^(packages\/rove-daemon\/src\/mods\/|packages\/rove-daemon\/src\/client\/detached-spawn\.ts$|packages\/rove\/test\/behavior\/mod-process\/|packages\/rove-harness\/e2e\/mod-windows|\.github\/workflows\/mod-windows\.yml$)/,
    ),
  }
}

export function sdkNeedsBuild(root) {
  const sdkDir = join(root, "packages", "rove-mod-sdk")
  const srcDir = join(sdkDir, "src")
  const distDir = join(sdkDir, "dist")
  if (!existsSync(srcDir) || !existsSync(distDir)) return true
  const srcFiles = readdirSync(srcDir).filter((f) => f.endsWith(".ts"))
  if (srcFiles.length === 0) return false
  let newestInput = 0
  for (const cfg of ["package.json", "tsconfig.json", "tsconfig.build.json"]) {
    const p = join(sdkDir, cfg)
    if (existsSync(p)) newestInput = Math.max(newestInput, statSync(p).mtimeMs)
  }
  for (const f of srcFiles) newestInput = Math.max(newestInput, statSync(join(srcDir, f)).mtimeMs)
  for (const f of srcFiles) {
    const stem = f.slice(0, -3)
    for (const ext of [".js", ".d.ts"]) {
      const out = join(distDir, `${stem}${ext}`)
      if (!existsSync(out) || statSync(out).mtimeMs < newestInput) return true
    }
  }
  return false
}

export function stripSdkBuildPrefix(script) {
  if (typeof script !== "string") return null
  for (const prefix of SDK_BUILD_PREFIXES) {
    if (script.startsWith(`${prefix}bun `)) return script.slice(`${prefix}bun `.length).trim().split(/\s+/)
  }
  return null
}

export function bunSupportsParallel(version) {
  const m = /^(\d+)\.(\d+)/.exec(String(version ?? "").trim())
  if (!m) return false
  const major = Number(m[1])
  const minor = Number(m[2])
  return major > 1 || (major === 1 && minor >= 4)
}

export function packageTestCommand(pkgDir, pkg, parallelSupported, workers) {
  const script = pkg?.scripts?.test?.trim()
  if (parallelSupported && script && /^bun\s+test(\s|$)/.test(script)) {
    const rest = script.slice(script.indexOf("test") + 4).trim()
    return { args: ["test", `--parallel=${workers}`, ...rest.split(/\s+/).filter((arg) => arg && !arg.startsWith("--parallel"))], cwd: pkgDir }
  }
  if (/^vitest run(\s|$)/.test(script ?? "")) {
    return { args: ["x", ...script.split(/\s+/), `--maxWorkers=${workers}`], cwd: pkgDir }
  }
  return { args: ["--filter", pkg.name, "test"], cwd: null }
}
