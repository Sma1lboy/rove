import { execFileSync } from "node:child_process"
import { analyzeDiffRisk, parseNumstat } from "@sma1lboy/rove-core/verify/risk.ts"
import { documentedCodes, sourceCodes } from "./error-contract.ts"

export type Case = {
  head: string
  pr: number
  level: string
  signals: string[]
  introduced: string[]
  resolved: string[]
}
const gitIn =
  (cwd: string) =>
  (...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 128 * 1024 * 1024 })
const roots = ["packages/rove/src/cli", "packages/rove-api/src/cli"]
const contract = "docs/API-CONTRACT.md"

function reader(git: ReturnType<typeof gitIn>) {
  const cache = new Map<string, Set<string>>()
  return (ref: string) => {
    const raised = new Set<string>()
    let documented: Set<string> | undefined
    for (const line of git("ls-tree", "-r", ref, "--", contract, ...roots)
      .trimEnd()
      .split("\n")) {
      const [entry, path] = line.split("\t")
      if (!path || (path !== contract && !path.endsWith(".ts"))) continue
      const oid = entry.split(" ")[2]
      let codes = cache.get(oid)
      if (!codes) {
        const src = git("cat-file", "blob", oid)
        codes = path === contract ? documentedCodes(src) : sourceCodes(src)
        cache.set(oid, codes)
      }
      if (path === contract) documented = codes
      else for (const code of codes) raised.add(code)
    }
    if (!documented?.size || !raised.size) throw Error(`No comparable error contract at ${ref}`)
    return [...raised].filter((c) => !documented.has(c)).sort()
  }
}

export function replay(ref: string, count: number, cwd = process.cwd()) {
  const git = gitIn(cwd)
  if (!Number.isSafeInteger(count) || count < 1 || count > 5000) throw Error("Expected 1–5000 PRs")
  const head = git("rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`).trim()
  const rows: Case[] = []
  const missing = reader(git)
  const log = git("log", "--first-parent", "--format=%H %s", head)
  for (const line of log.split("\n")) {
    const match = line.match(/^([a-f0-9]+) .*\(#(\d+)\)$/)
    if (!match) continue
    const [, oid, pr] = match
    const diff = (...flags: string[]) =>
      git("diff", "--no-ext-diff", "--no-textconv", "--no-renames", ...flags, `${oid}^`, oid)
    const entries = parseNumstat(diff("--numstat"))
    const risk = analyzeDiffRisk(diff("--no-color"), entries)
    const touched = entries.some((e) => e.path === contract || roots.some((root) => e.path.startsWith(`${root}/`)))
    const before = touched ? missing(`${oid}^`) : []
    const after = touched ? missing(oid) : []
    rows.push({
      head: oid,
      pr: Number(pr),
      level: risk.level,
      signals: risk.signals.map((s) => s.code),
      introduced: after.filter((c) => !before.includes(c)),
      resolved: before.filter((c) => !after.includes(c)),
    })
    if (rows.length === count) break
  }
  const levels = Object.fromEntries(
    ["L0", "L1", "L2"].map((level) => [level, rows.filter((row) => row.level === level).length]),
  )
  return { head, requested: count, analyzed: rows.length, levels, rows: rows.reverse() }
}
if (import.meta.main)
  console.log(JSON.stringify(replay(process.argv[2] ?? "origin/main", Number(process.argv[3] ?? 500)), null, 2))
