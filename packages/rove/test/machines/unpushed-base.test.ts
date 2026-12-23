import { execFileSync } from "node:child_process"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { forwardVerb } from "@sma1lboy/rove-core/machines/forward.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { afterEach, expect, it, vi } from "vitest"

const deck = { alias: "deck", host: "deck", auth: { kind: "key" as const } }

afterEach(() => void vi.restoreAllMocks())

it("a base branch only this computer has is refused, with both ways out in the message", async () => {
  const repo = mkdtempSync(join(tmpdir(), "rove-base-"))
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { stdio: "pipe" })
  git("init", "-q", "-b", "feat/x")
  git("remote", "add", "origin", "https://github.com/acme/api.git")
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "local only")
  const asked: string[] = []
  let found = repo
  vi.spyOn(RoveDaemonClient.prototype, "connect").mockResolvedValue(undefined as never)
  vi.spyOn(RoveDaemonClient.prototype, "request").mockImplementation(async (_name, payload) => {
    const { verb } = payload as { verb: string }
    asked.push(verb)
    return { ok: true, result: verb === "repo-match" ? { repo: found } : { taskId: "T1" } } as never
  })
  const refused = await forwardVerb(deck, "add", { repo, "base-branch": "feat/x" }, "unused")
  expect(refused).toMatchObject({ ok: false, error: { code: "UNPUSHED_BASE" } })
  if (refused.ok) return
  expect(refused.error.message).toContain(`${repo} on this computer`)
  expect(refused.error.hint).toContain("push -u origin feat/x")
  expect(refused.error.hint).toContain("--repo github.com/acme/api")
  expect(asked).toEqual(["repo-match"])

  const named = await forwardVerb(deck, "add", { repo: "github.com/acme/api", "base-branch": "feat/x" }, "unused")
  expect(named).toMatchObject({ ok: true, result: { taskId: "T1" } })

  const hint = async () => {
    const answer = await forwardVerb(deck, "add", { repo, "base-branch": "feat/x" }, "unused")
    return answer.ok ? "" : answer.error.hint
  }
  git("remote", "set-url", "origin", "git@work:acme/api.git")
  expect(await hint()).not.toContain("--repo")
  git("remote", "set-url", "origin", "git@git.corp.com:api.git")
  expect(await hint()).not.toContain("--repo")
  found = "/there/api"
  expect(await hint()).toContain("--repo /there/api")
})
