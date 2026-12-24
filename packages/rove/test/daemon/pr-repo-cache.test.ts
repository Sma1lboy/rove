import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { LEGACY_RECHECK_MS, makeGhPrRunners, makeGhPrViewRunner } from "@sma1lboy/rove-daemon/daemon/pr/pr-gh-runner.ts"
import {
  Lru,
  PR_DETAIL_MAX_AGE_MS,
  detailReusable,
  githubRepoFromRemotes,
  parseGhApiInclude,
} from "@sma1lboy/rove-daemon/daemon/pr/pr-repo-cache.ts"
import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { daemonRuntime } from "../../src/core/daemon-runtime.ts"

describe("pr repo cache pure logic", () => {
  test("resolves the github slug the way gh picks its base remote", () => {
    expect(githubRepoFromRemotes("remote.origin.url git@github.com:Me/Fork.git")).toBe("me/fork")
    expect(
      githubRepoFromRemotes(
        "remote.origin.url https://github.com/me/fork.git\nremote.upstream.url https://github.com/org/repo",
      ),
    ).toBe("org/repo")
    expect(
      githubRepoFromRemotes(
        "remote.origin.url ssh://git@github.com/me/fork.git\nremote.origin.gh-resolved base\nremote.upstream.url https://github.com/org/repo",
      ),
    ).toBe("me/fork")
    expect(githubRepoFromRemotes("remote.origin.url git@ghe.corp.example:org/repo.git")).toBeUndefined()
    expect(githubRepoFromRemotes("")).toBeUndefined()
  })

  test("parses gh api -i output for 200 and 304, rejects anything else", () => {
    expect(parseGhApiInclude('HTTP/2.0 200 OK\r\nEtag: W/"abc"\r\n\r\n[1]')).toEqual({
      status: 200,
      etag: 'W/"abc"',
      body: [1],
    })
    expect(parseGhApiInclude('HTTP/2.0 304 Not Modified\nEtag: "abc"\n\n')).toEqual({ status: 304 })
    expect(parseGhApiInclude("HTTP/2.0 404 Not Found\n\n{}")).toBeUndefined()
    expect(parseGhApiInclude("")).toBeUndefined()
  })

  test("LRU evicts the least recently used entry past its cap", () => {
    const lru = new Lru<string, number>(2)
    lru.set("a", 1)
    lru.set("b", 2)
    lru.get("a")
    lru.set("c", 3)
    expect([lru.get("a"), lru.get("b"), lru.get("c"), lru.size]).toEqual([1, undefined, 3, 2])
  })

  test("a cached detail is reused only while the PR is unchanged and settled", () => {
    const pr = { url: "u", headRef: "b", headSha: "s1", updatedAt: "t1" }
    const done = {
      headSha: "s1",
      updatedAt: "t1",
      fetchedAt: 0,
      view: { statusCheckRollup: [{ status: "COMPLETED" }] },
    }
    expect(detailReusable(done, pr, 1000)).toBe(true)
    expect(detailReusable(done, { ...pr, headSha: "s2" }, 1000)).toBe(false)
    expect(detailReusable(done, { ...pr, updatedAt: "t2" }, 1000)).toBe(false)
    expect(detailReusable(done, pr, PR_DETAIL_MAX_AGE_MS)).toBe(false)
    expect(detailReusable({ ...done, view: { statusCheckRollup: [{ status: "IN_PROGRESS" }] } }, pr, 1000)).toBe(false)
    expect(detailReusable({ ...done, view: { mergeable: "UNKNOWN" } }, pr, 1000)).toBe(false)
  })
})

let tmp: string
let clock: number
const savedPath = process.env.PATH

function file(name: string): string {
  return path.join(tmp, name)
}

function setOpenPrs(prs: Array<{ number: number; ref: string; sha: string }>, etag: string): void {
  const body = prs.map((p) => ({
    html_url: `https://github.com/org/repo/pull/${p.number}`,
    number: p.number,
    updated_at: "2026-12-01T00:00:00Z",
    head: { ref: p.ref, sha: p.sha },
  }))
  fs.writeFileSync(file("prs.json"), JSON.stringify(body))
  fs.writeFileSync(file("etag"), etag)
}

function calls(): string[] {
  return fs.existsSync(file("log")) ? fs.readFileSync(file("log"), "utf8").trim().split("\n") : []
}

function makeRepo(name: string, remote: string): string {
  const dir = path.join(tmp, name)
  fs.mkdirSync(dir)
  execFileSync("git", ["init", "-q"], { cwd: dir })
  execFileSync("git", ["remote", "add", "origin", remote], { cwd: dir })
  return dir
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rove-prcache-"))
  clock = 1_000_000
  const bin = path.join(tmp, "bin")
  fs.mkdirSync(bin)
  fs.writeFileSync(
    path.join(bin, "gh"),
    `#!/bin/sh
echo "$*" >> "$FAKE_GH_DIR/log"
case "$1 $2" in
  "api -i")
    case "$*" in *"If-None-Match: $(cat "$FAKE_GH_DIR/etag")"*) printf 'HTTP/2.0 304 Not Modified\\n\\n'; echo "gh: HTTP 304" >&2; exit 1 ;; esac
    printf 'HTTP/2.0 200 OK\\nEtag: %s\\n\\n' "$(cat "$FAKE_GH_DIR/etag")"; cat "$FAKE_GH_DIR/prs.json" ;;
  "pr view") n="\${3##*/}"; echo "{\\"number\\":$n,\\"state\\":\\"OPEN\\",\\"statusCheckRollup\\":[{\\"status\\":\\"COMPLETED\\",\\"conclusion\\":\\"SUCCESS\\"}]}" ;;
  "pr list") echo '[{"number":5,"state":"OPEN"}]' ;;
  *) exit 1 ;;
esac
`,
    { mode: 0o755 },
  )
  process.env.PATH = `${bin}:${savedPath}`
  process.env.FAKE_GH_DIR = tmp
})

afterEach(() => {
  process.env.PATH = savedPath
  Reflect.deleteProperty(process.env, "FAKE_GH_DIR")
  fs.rmSync(tmp, { recursive: true, force: true })
})

const runner = (cacheMax?: number) =>
  makeGhPrViewRunner(daemonRuntime.prStatus.classify, daemonRuntime.prStatus.viewFields, {
    now: () => clock,
    ...(cacheMax ? { cacheMax } : {}),
  })

describe("makeGhPrViewRunner open-PR fast path", () => {
  test("an archived task's branch costs nothing past the shared list, and still finds a PR opened on it", async () => {
    const wt = makeRepo("wt", "git@github.com:org/repo.git")
    setOpenPrs([{ number: 2, ref: "b", sha: "s2" }], '"e1"')
    const run = runner()
    expect(await run(wt, "a", 1, false, true)).toEqual({ kind: "empty" })
    expect(await run(wt, "b", undefined, false, true)).toMatchObject({ kind: "pr", view: { number: 2 } })
    expect(calls().map((c) => c.split(" ").slice(0, 2).join(" "))).toEqual(["api -i", "pr view"])
  })

  test("a repo with no remote, or a worktree that is gone, never starts gh", async () => {
    const wt = makeRepo("wt", "git@github.com:org/repo.git")
    execFileSync("git", ["remote", "remove", "origin"], { cwd: wt })
    const run = runner()
    expect(await run(wt, "a")).toEqual({ kind: "error", error: "no-remote" })
    expect(await run(path.join(tmp, "gone"), "a")).toEqual({ kind: "error", error: "worktree-missing" })
    expect(calls()).toEqual([])
  })

  test("the wait doubles while a branch without an open PR does not move", async () => {
    setOpenPrs([], '"e1"')
    const wt = makeRepo("wt", "git@github.com:org/repo.git")
    const run = runner()
    for (let elapsed = 0; elapsed < 12 * 60; elapsed += 10) {
      await run(wt, "a")
      clock += 10 * 60_000
    }
    const listed = calls().filter((c) => c.startsWith("pr list --head")).length
    expect(listed).toBe(6)
  })

  test("a session's finished PR is read from the shared list until it is open again", async () => {
    setOpenPrs([{ number: 1, ref: "a", sha: "s1" }], '"e1"')
    const { runUrl } = makeGhPrRunners(daemonRuntime.prStatus.classify, daemonRuntime.prStatus.viewFields, {
      now: () => clock,
    })
    const url = (n: number) => `https://github.com/org/repo/pull/${n}`
    expect(await runUrl(url(7), tmp, true)).toEqual({ kind: "empty" })
    expect(calls().filter((c) => c.startsWith("pr view"))).toEqual([])
    expect(await runUrl(url(1), tmp, true)).toMatchObject({ kind: "pr", view: { number: 1 } })
    expect(await runUrl(url(8), tmp, false)).toMatchObject({ kind: "pr", view: { number: 8 } })
  })

  test("branches of one repo share a single list request, then reuse it via 304 without re-viewing", async () => {
    const wt = makeRepo("wt", "git@github.com:org/repo.git")
    setOpenPrs(
      [
        { number: 1, ref: "a", sha: "s1" },
        { number: 2, ref: "b", sha: "s2" },
      ],
      '"e1"',
    )
    const run = runner()
    const first = await Promise.all([run(wt, "a"), run(wt, "b")])
    expect(first).toMatchObject([
      { kind: "pr", view: { number: 1 } },
      { kind: "pr", view: { number: 2 } },
    ])
    expect(calls().filter((c) => c.startsWith("api"))).toHaveLength(1)
    expect(calls().filter((c) => c.startsWith("pr view"))).toHaveLength(2)

    clock += 30_000
    fs.writeFileSync(file("log"), "")
    expect(await run(wt, "a")).toMatchObject({ kind: "pr", view: { number: 1 } })
    expect(await run(wt, "b")).toMatchObject({ kind: "pr", view: { number: 2 } })
    expect(calls()).toEqual([expect.stringContaining('If-None-Match: "e1"')])
  })

  test("a new head sha refreshes the etag and re-views only the moved PR", async () => {
    const wt = makeRepo("wt", "https://github.com/org/repo")
    setOpenPrs(
      [
        { number: 1, ref: "a", sha: "s1" },
        { number: 2, ref: "b", sha: "s2" },
      ],
      '"e1"',
    )
    const run = runner()
    await run(wt, "a")
    await run(wt, "b")
    setOpenPrs(
      [
        { number: 1, ref: "a", sha: "s1-next" },
        { number: 2, ref: "b", sha: "s2" },
      ],
      '"e2"',
    )
    clock += 30_000
    fs.writeFileSync(file("log"), "")
    await run(wt, "a")
    await run(wt, "b")
    expect(calls()).toEqual([
      expect.stringContaining('If-None-Match: "e1"'),
      expect.stringMatching(/^pr view https:\/\/github.com\/org\/repo\/pull\/1 /),
    ])
    clock += 30_000
    fs.writeFileSync(file("log"), "")
    await run(wt, "a")
    expect(calls()).toEqual([expect.stringContaining('If-None-Match: "e2"')])
  })

  test("a branch with no open PR, a non-github remote, or a failed list falls back to gh pr list", async () => {
    setOpenPrs([], '"e1"')
    const gh = makeRepo("gh", "git@github.com:org/repo.git")
    const ghe = makeRepo("ghe", "git@ghe.corp.example:org/repo.git")
    const run = runner()
    expect(await run(gh, "nope")).toMatchObject({ kind: "pr", view: { number: 5 } })
    expect(await run(ghe, "a")).toMatchObject({ kind: "pr", view: { number: 5 } })
    fs.writeFileSync(file("prs.json"), "not json")
    fs.writeFileSync(file("etag"), '"e9"')
    clock += 30_000
    expect(await run(gh, "a")).toMatchObject({ kind: "pr", view: { number: 5 } })
    expect(calls().filter((c) => c.startsWith("pr list --head"))).toHaveLength(3)
    expect(calls().filter((c) => c.startsWith("api"))).toHaveLength(2)
  })

  test("a branch with no open PR asks gh pr list again only once its head moves or the recheck is due", async () => {
    setOpenPrs([], '"e1"')
    const wt = makeRepo("wt", "git@github.com:org/repo.git")
    const run = runner()
    const listed = () => calls().filter((c) => c.startsWith("pr list --head")).length
    await run(wt, "a")
    expect(listed()).toBe(1)
    clock += 60_000
    expect(await run(wt, "a")).toEqual({ kind: "empty" })
    expect(listed()).toBe(1)
    await run(wt, "a", 5, true)
    expect(listed()).toBe(2)
    execFileSync("git", ["-c", "user.email=a@b", "-c", "user.name=a", "commit", "-q", "--allow-empty", "-m", "x"], {
      cwd: wt,
    })
    await run(wt, "a")
    expect(listed()).toBe(3)
    clock += LEGACY_RECHECK_MS
    await run(wt, "a")
    expect(listed()).toBe(4)
  })

  test("the list cache is bounded: an evicted repo refetches without an etag", async () => {
    setOpenPrs([{ number: 1, ref: "a", sha: "s1" }], '"e1"')
    const one = makeRepo("one", "git@github.com:org/one.git")
    const two = makeRepo("two", "git@github.com:org/two.git")
    const run = runner(1)
    await run(one, "a")
    await run(two, "a")
    clock += 30_000
    fs.writeFileSync(file("log"), "")
    await run(one, "a")
    const api = calls().filter((c) => c.startsWith("api"))
    expect(api).toHaveLength(1)
    expect(api[0]).not.toContain("If-None-Match")
  })
})
