import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it } from "vitest"
import { replay } from "../../scripts/replay-reviews.ts"

it("counts a missed contract once, follows its fix and leaves HEAD untouched", () => {
  const root = mkdtempSync(join(tmpdir(), "rove-replay-"))
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@rove.run", ...args], {
      cwd: root,
      encoding: "utf8",
    }).trim()
  try {
    git("init", "-q")
    const file = "packages/rove-api/src/cli"
    mkdirSync(join(root, file), { recursive: true })
    mkdirSync(join(root, "docs"))
    const doc = join(root, "docs/API-CONTRACT.md")
    const initial = "## Codes the CLI itself raises\n| `ONE` | example |\n"
    writeFileSync(doc, initial)
    const source = join(root, file, "cmd.ts")
    const first = 'throw new ApiError("one", "ONE")'
    writeFileSync(source, first)
    git("add", ".")
    git("commit", "-qm", "seed")
    writeFileSync(source, `${first}\nthrow new ApiError("two", "TWO")`)
    git("commit", "-qam", "change (#1)")
    git("commit", "--allow-empty", "-qm", "other (#2)")
    writeFileSync(doc, `${initial}| \`TWO\` | example |\n`)
    git("commit", "-qam", "fix (#3)")
    const head = git("rev-parse", "HEAD")
    expect(replay("HEAD", 3, root).rows).toMatchObject([
      { pr: 1, introduced: ["TWO"] },
      { pr: 2, introduced: [] },
      { pr: 3, resolved: ["TWO"] },
    ])
    expect(git("rev-parse", "HEAD")).toBe(head)
    expect(git("status", "--porcelain")).toBe("")
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
