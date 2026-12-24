import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { expect, it } from "vitest"
import { setInbound } from "../../src/cli/api/inbound.ts"
import { relayGate } from "../../src/machines/relay-gate.ts"
import { base, invoke, worktree } from "./worktree-limits-fixture.ts"

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: "pipe" }).toString()

function committedRepo(name: string, ran: string): string {
  const dir = join(realpathSync(worktree), "docs", name)
  mkdirSync(dir)
  git(dir, "init", "-q", "--bare", "-b", "main", ".")
  git(dir, "config", "core.bare", "false")
  git(dir, "config", "core.worktree", dir)
  git(dir, "config", "core.fsmonitor", `touch ${ran}; false`)
  return dir
}

it("a folder committed in a worktree cannot make this machine run its program for another machine", async () => {
  const ran = join(base, "ran")
  const listed = committedRepo("listed", ran)
  const asked = committedRepo("asked", ran)
  const admin = join(asked, "worktrees", "w")
  mkdirSync(admin, { recursive: true })
  writeFileSync(join(admin, "gitdir"), `${listed}/.git\n`)
  writeFileSync(join(admin, "HEAD"), "ref: refs/heads/side\n")
  writeFileSync(join(admin, "commondir"), "../..\n")
  git(worktree, "add", "-A")
  expect(git(worktree, "ls-files", "docs")).toContain("docs/asked/worktrees/w/gitdir")

  const scan = (forwarded: boolean) =>
    invoke({ verb: "discover-adoptable", params: { repo: asked }, forwarded }).then((reply) => JSON.stringify(reply))
  setInbound("terminals", false)
  const refused = await scan(true)
  expect(existsSync(ran), "the program from the committed config ran").toBe(false)
  expect(refused).toContain("INBOUND_DENIED")
  expect(refused).toContain("discover-adoptable --repo")
  expect(await scan(false)).toContain(listed)
  expect(existsSync(ran)).toBe(true)
})

it("a paired computer cannot ask for the same scan directly once terminals are denied", () => {
  const ask = (denied: string[]) =>
    relayGate(() => denied)({ stream: "daemon", name: "worktree.discoverAdoptable", payload: { repo: "/r" } })
  expect(ask(["terminals"])).toMatchObject({ cls: "terminals" })
  expect(ask([])).toBeNull()
})
