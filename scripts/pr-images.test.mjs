import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

const SCRIPT = join(import.meta.dirname, "pr-images.mjs")

test("images reach the remote and the local folder, no branch gains them, and nothing goes out unchecked", () => {
  const root = mkdtempSync(join(tmpdir(), "rove-pr-images-"))
  const [remote, work, kept] = ["remote.git", "work", "kept"].map((name) => join(root, name))
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim()
  git("init", "-q", "--bare", remote)
  git("init", "-q", work)
  const inWork = (...args) => git("-C", work, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args)
  inWork("remote", "add", "origin", remote)
  inWork("commit", "-q", "--allow-empty", "-m", "start")
  const image = join(root, "before.png")
  writeFileSync(image, Buffer.from([0x89, 0x50, 0x0d, 0x0a, 0xff]))
  const identity = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" }
  const run = (...args) =>
    spawnSync(process.execPath, [SCRIPT, "a-change", image, ...args], {
      cwd: work,
      encoding: "utf8",
      env: { ...process.env, ...identity, ROVE_PR_IMAGES_DIR: kept },
    })

  assert.equal(run().status, 1)
  assert.equal(git("-C", remote, "for-each-ref"), "")

  const { status, stdout, stderr } = run("--checked")
  assert.equal(status, 0, stderr)
  const [, commit] = stdout.match(/^!\[before\]\(https:\/\/raw\.githubusercontent\.com\/Sma1lboy\/rove\/([0-9a-f]{40})\/before\.png\)$/m)
  assert.equal(git("-C", remote, "for-each-ref", "--format=%(refname)"), `refs/pr-images/${commit}`)
  assert.deepEqual(execFileSync("git", ["-C", remote, "show", `${commit}:before.png`]), readFileSync(image))
  assert.deepEqual(readFileSync(join(kept, `a-change-${commit.slice(0, 12)}`, "before.png")), readFileSync(image))
  assert.equal(inWork("status", "--porcelain"), "")
  assert.equal(inWork("ls-files"), "")
})
