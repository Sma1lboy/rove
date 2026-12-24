import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, symlinkSync } from "node:fs"
import { dirname, join } from "node:path"
import { addSavedRepo } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { ApiParams, DaemonRequestName } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { setInbound } from "../../src/cli/api/inbound.ts"
import {
  HERE,
  base,
  bootMachine,
  changed,
  hub,
  invoke,
  mcp,
  secret,
  sessionIn,
  worktree,
} from "./worktree-limits-fixture.ts"

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: "pipe" })

function repoWithWorktree(name: string): { repo: string; tree: string } {
  const repo = join(base, name)
  const tree = join(base, `${name}-tree`)
  mkdirSync(repo)
  git(repo, "init", "-q", "-b", "main")
  git(repo, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", name)
  git(repo, "worktree", "add", "-q", "-b", `${name}-side`, tree)
  return { repo, tree }
}

let other: RoveDaemonClient
let known: { repo: string; tree: string }
let unknown: { repo: string; tree: string }

const ask = (client: RoveDaemonClient, name: DaemonRequestName, payload: Record<string, unknown>): Promise<string> =>
  client.request(name, payload).then(JSON.stringify, (err: Error) => `${err.name}: ${err.message}`)
const verb = (name: string, params: ApiParams, forwarded = true): Promise<string> =>
  invoke({ verb: name, params, forwarded }).then((reply) => JSON.stringify(reply))

beforeEach(() => {
  other = new RoveDaemonClient(hub.socketPath, "laptop")
  known = repoWithWorktree("known")
  unknown = repoWithWorktree("unknown")
  addSavedRepo(known.repo)
})
afterEach(() => other.close())

describe("another machine, once this one denies terminals", () => {
  beforeEach(() => setInbound("terminals", false))

  it("adopts worktrees of this machine's projects only, whichever way it asks", async () => {
    const roundabout = `${known.repo}/../unknown`
    const link = join(worktree, "project")
    symlinkSync(unknown.repo, link)
    for (const repo of [unknown.repo, roundabout, link, join(base, "nowhere")]) {
      const direct = await ask(other, "worktree.adopt", { repo, worktreePath: unknown.tree })
      const viaVerb = await verb("adopt", { repo, worktree: unknown.tree })
      for (const said of [direct, viaVerb]) {
        expect(said, repo).toContain("INBOUND_DENIED")
        expect(said, repo).toContain("rove machine inbound allow terminals")
      }
    }
    expect(changed).toEqual([])
    expect(await ask(other, "worktree.adopt", { repo: known.repo, worktreePath: known.tree })).toContain("01CHANGED")
    expect(await verb("adopt", { repo: known.repo, worktree: known.tree })).toContain("01CHANGED")
    expect(changed).toEqual([`adopt ${known.repo}`, `adopt ${known.repo}`])
  })

  it("removes worktrees of this machine's projects only", async () => {
    for (const path of [unknown.tree, `${known.tree}/../unknown-tree`, dirname(secret)]) {
      expect(await ask(other, "worktree.remove", { path, force: true }), path).toContain("INBOUND_DENIED")
    }
    expect(existsSync(unknown.tree)).toBe(true)
    expect(existsSync(secret)).toBe(true)
    expect(await ask(other, "worktree.remove", { path: known.tree, force: false })).toContain('"removed":true')
    expect(existsSync(known.tree)).toBe(false)
  })

  it("hears the same about a folder that exists and one that does not", async () => {
    const asked = [dirname(secret), secret, unknown.repo, join(base, "nowhere")]
    const climb = `a.b/${"../".repeat(30)}`
    const [there, not] = [`${climb}etc/hosts`, `${climb}etc/nowhere`]
    const relative = (path: string) => verb("repo-match", { path }).then((text) => text.replaceAll(path, "PATH"))
    expect(await relative(there)).toBe(await relative(not))
    const said = await Promise.all(
      asked.map(async (path) => (await verb("repo-match", { path })).replaceAll(path, "PATH")),
    )
    expect(said[0]).toContain("INBOUND_DENIED")
    expect(new Set(said).size).toBe(1)
    expect(await verb("repo-match", { path: known.repo })).toContain('"folder":false')
    expect(await verb("repo-match", { path: worktree })).not.toContain("INBOUND_DENIED")
  })

  it("still starts sessions wherever it could: that is what denying create is for", async () => {
    expect(await ask(other, "task.openDir", { dir: unknown.repo })).toContain("01CHANGED")
    expect(await ask(other, "project.ensure", { repo: unknown.repo })).toContain(unknown.repo)
    expect(await verb("add", { repo: unknown.repo, "worktree-only": true })).not.toContain("INBOUND_DENIED")
    expect(await verb("update", { "task-id": HERE, project: unknown.repo })).not.toContain("INBOUND_DENIED")
    expect(changed).toEqual([
      `open ${unknown.repo}`,
      `ensure ${unknown.repo}`,
      `create ${unknown.repo}`,
      `move ${unknown.repo}`,
    ])
  })
})

it("the owner, and a machine that is not limited, adopt and remove as before", async () => {
  expect(await ask(other, "worktree.adopt", { repo: unknown.repo, worktreePath: unknown.tree })).toContain("01CHANGED")
  setInbound("terminals", false)
  const own = hub.client()
  expect(await ask(own, "worktree.adopt", { repo: unknown.repo, worktreePath: unknown.tree })).toContain("01CHANGED")
  expect(await verb("adopt", { repo: unknown.repo, worktree: unknown.tree }, false)).toContain("01CHANGED")
  expect(await verb("repo-match", { path: dirname(secret) }, false)).toContain('"folder":true')
  expect(await ask(own, "worktree.remove", { path: unknown.tree, force: false })).toContain('"removed":true')
})

it("a session in one folder of a repository does not make the whole repository a project", async () => {
  const part = join(unknown.repo, "part")
  mkdirSync(part)
  sessionIn(part)
  setInbound("terminals", false)
  expect(await ask(other, "worktree.adopt", { repo: part, worktreePath: unknown.tree })).toContain("INBOUND_DENIED")
  expect(await verb("adopt", { repo: part, worktree: unknown.tree })).toContain("INBOUND_DENIED")
  expect(await ask(other, "worktree.remove", { path: unknown.tree, force: true })).toContain("INBOUND_DENIED")
  expect(existsSync(unknown.tree)).toBe(true)
  expect(changed).toEqual([])
})

it("only a readonly MCP client is kept from asking about any folder; standard works as it did", async () => {
  const [there, not] = [dirname(secret), join(base, "nowhere")]
  for (const path of [there, not]) {
    const said = await mcp("readonly", "repo-match", { path })
    expect(said, path).toContain("MCP_FORBIDDEN")
    expect(said, path).toContain("--mode standard")
  }
  expect(await mcp("readonly", "repo-match", { path: known.repo })).not.toContain("MCP_FORBIDDEN")
  expect(await mcp("standard", "repo-match", { path: there })).toContain('"folder": true')
  expect(await mcp("standard", "adopt", { repo: unknown.repo, worktree: unknown.tree })).toContain("01CHANGED")
  expect(await mcp("standard", "update", { "task-id": HERE, project: unknown.repo })).not.toContain("MCP_FORBIDDEN")
  expect(changed).toEqual([`adopt ${unknown.repo}`, `move ${unknown.repo}`])
})

it("a limited computer stays limited whatever the MCP client that asks it may do", async () => {
  await bootMachine()
  setInbound("terminals", false)
  for (const mode of ["standard", "full"] as const) {
    const path = dirname(secret)
    expect(await mcp(mode, "repo-match", { path }, "narwhal"), mode).toContain("INBOUND_DENIED")
    expect(await mcp(mode, "adopt", { repo: path, worktree: unknown.tree }, "narwhal"), mode).toContain(
      "INBOUND_DENIED",
    )
  }
  expect(changed).toEqual([])
})
