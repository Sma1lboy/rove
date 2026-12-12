import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { documentedCodes, sourceCodes } from "./error-contract.ts"
import { type Case, replay } from "./replay-reviews.ts"

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim()
const testPath = "packages/rove/test/verify/error-contract-history.test.ts"
export function pairs(rows: Case[]) {
  const pending = new Map<string, Case>()
  const seen = new Set<number>()
  const result = []
  for (const row of rows) {
    for (const code of row.resolved) {
      const broken = pending.get(code)
      pending.delete(code)
      if (!broken || seen.has(broken.pr) || broken.pr === row.pr) continue
      seen.add(broken.pr)
      result.push({ broken, fixed: row, code })
    }
    for (const code of row.introduced) if (!pending.has(code)) pending.set(code, row)
  }
  return result
}

function sample({ broken, fixed, code }: ReturnType<typeof pairs>[number]) {
  const docs = (head: string) => git("show", `${head}:docs/API-CONTRACT.md`)
  if (documentedCodes(docs(broken.head)).has(code) || !documentedCodes(docs(fixed.head)).has(code)) return
  const patch = git(
    "diff",
    "--no-ext-diff",
    "--no-textconv",
    "-U0",
    `${broken.head}^`,
    broken.head,
    "--",
    "packages/rove/src/cli",
    "packages/rove-api/src/cli",
  )
  const added = patch
    .split("\n")
    .filter((l) => l.startsWith("+") && !l.startsWith("+++"))
    .map((l) => l.slice(1))
    .join("\n")
  const expression = Array.from(
    added.matchAll(/(?:new ApiError|\bfail)\((?:[^()]|\([^()]*\))*?,\s*"([A-Z][A-Z_]*)"/g),
  ).find((m) => m[1] === code)?.[0]
  if (!expression || expression.length > 400 || !sourceCodes(expression).has(code)) return
  const line = docs(fixed.head)
    .split("\n")
    .find((l) => l.startsWith(`| \`${code}\` |`))
  if (!line) return
  return { introduced: broken.pr, resolved: fixed.pr, code, source: expression, line }
}

export function generate(rows: Case[]) {
  const examples = pairs(rows).map(sample).filter(Boolean)
  if (examples.length < 2) return
  const test = `import {expect,it} from "vitest"
import {sourceCodes,documentedCodes} from "../../scripts/error-contract.ts"

const examples=${JSON.stringify(examples, null, 2)}
it.each(examples)("detects the missing code from #$introduced and its repair in #$resolved",({source,line,code})=>{
 const header="## Codes the CLI itself raises\\n"
 const missing=(doc:string)=>[...sourceCodes(source)].filter(value=>!documentedCodes(doc).has(value))
 expect(missing(header)).toEqual([code])
 expect(missing(header+line)).toEqual([])
})
`
  return { test, examples }
}

function main() {
  const mode = process.argv[2] ?? "--preview"
  if (!["--preview", "--write", "--publish"].includes(mode)) throw Error("Use --preview, --write or --publish")
  if (existsSync(testPath)) {
    console.log("This error contract already has a historical guard")
    return
  }
  const branch = git("branch", "--show-current")
  if (
    mode !== "--preview" &&
    (!branch.startsWith("test/replay-") ||
      git("status", "--porcelain") ||
      git("rev-parse", "HEAD") !== git("rev-parse", "origin/main"))
  )
    throw Error("Use a fresh test/replay-* Rove worktree at origin/main")
  const task = process.argv[3]
  if (mode === "--publish") {
    if (!task) throw Error("Pass the worktree task ID after --publish")
    const { task: owner } = JSON.parse(
      execFileSync("rove", ["api", "get-task", "--task-id", task], { encoding: "utf8" }),
    )
    if (owner.worktreePath !== process.cwd() || owner.branch !== branch || !owner.worktreeOnly)
      throw Error("Task does not own this isolated worktree")
  }
  const candidate = generate(replay("origin/main", 500).rows)
  if (!candidate) {
    console.log("No repeated verified omissions")
    return
  }
  const evidence = candidate.examples.map((e) => `#${e?.introduced} → #${e?.resolved}`).join(", ")
  console.log(evidence)
  if (mode === "--preview") {
    console.log(candidate.test)
    return
  }
  writeFileSync(testPath, candidate.test, { flag: "wx" })
  const run = (cmd: string, args: string[], cwd = process.cwd()) => execFileSync(cmd, args, { cwd, stdio: "inherit" })
  run("bunx", ["biome", "check", "--write", testPath])
  run("bun", ["run", "test:fast", "test/verify/error-contract-history.test.ts"], "packages/rove")
  if (mode !== "--publish") return
  const body = join(mkdtempSync(join(tmpdir(), "rove-guard-")), "body.md")
  const title = "test(cli): retain reproduced error contract regressions"
  writeFileSync(
    body,
    `## What changed\n\nExercise the CLI contract scanner on previously missed errors and their documented fixes.\n\n## Evidence\n\nReplayed 500 merged PRs. Regression pairs: ${evidence}. The generated tests require each omission to fail and its repair to pass.\n`,
  )
  run("git", ["add", "--", testPath])
  run("git", ["commit", "-m", title, "--", testPath])
  run("bun", ["run", "pre-pr", "--", "--body-file", body])
  run("git", ["fetch", "origin"])
  if (git("rev-parse", "origin/main") !== git("rev-parse", "HEAD^"))
    throw Error("Main moved. Check the new base before pushing.")
  run("git", ["push", "-u", "origin", "HEAD"])
  const url = execFileSync("gh", ["pr", "create", "--base", "main", "--title", title, "--body-file", body], {
    encoding: "utf8",
  }).trim()
  console.log(url)
  run("rove", ["api", "pr-attach", "--task-id", task, "--url", url])
}
if (import.meta.main) main()
