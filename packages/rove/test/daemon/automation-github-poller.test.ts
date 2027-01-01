import { extractPrTriggerEvents } from "@sma1lboy/rove-daemon/daemon/automations/automation-events.ts"
import {
  type GithubPollState,
  type GithubPollerIo,
  noteGithubWebhookDelivery,
  pollGithubOnce,
} from "@sma1lboy/rove-daemon/daemon/automations/automation-github-poller.ts"
import type { DaemonTask } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { describe, expect, it, vi } from "vitest"
import { NOW, REPO, fakeDeps, tempStore } from "./automation-runner-fixtures.ts"

const at = new Date(NOW - 60_000).toISOString()

function repoEvent(id: string, type: string, payload: Record<string, unknown>) {
  return { id, type, created_at: at, actor: { login: "alice" }, payload }
}

function fakeIo(slug = "org/repo") {
  let saved: GithubPollState = {}
  const io = {
    events: [] as unknown[],
    etag: "e1",
    review: [] as unknown[],
    mine: [] as unknown[],
    calls: [] as string[][],
  }
  const value: GithubPollerIo = {
    gh: async (args) => {
      io.calls.push([...args])
      if (args[1] === "graphql")
        return JSON.stringify({ data: { review: { nodes: io.review }, mine: { nodes: io.mine } } })
      if (args.includes(`If-None-Match: ${io.etag}`)) return "HTTP/2.0 304 Not Modified\n\n"
      return `HTTP/2.0 200 OK\nEtag: ${io.etag}\n\n${JSON.stringify(io.events)}`
    },
    slugOf: async () => slug,
    load: async () => structuredClone(saved),
    save: async (state) => {
      saved = structuredClone(state)
    },
  }
  return { io, value }
}

function pr(url: string, extra: Record<string, unknown> = {}) {
  return {
    url,
    number: Number(url.split("/").pop()),
    headRefName: "feat/x",
    repository: { nameWithOwner: "org/repo" },
    ...extra,
  }
}

describe("GitHub event poller (no webhook, no public host)", () => {
  it("seeds repo events, then fires once per unseen event id (ids are not ordered) across ETag hits and restarts", async () => {
    const store = await tempStore()
    const triage = await store.create({
      name: "triage",
      repo: REPO,
      prompt: "Triage it",
      eventTriggers: [{ kind: "issue_opened" }],
      missedRunGraceMinutes: 60,
    })
    const release = await store.create({
      name: "scribe",
      repo: REPO,
      prompt: "Write notes",
      eventTriggers: [{ kind: "webhook", filter: { event: "release", action: "published" } }],
      missedRunGraceMinutes: 60,
    })
    await store.create({
      name: "everything",
      repo: REPO,
      prompt: "Unfiltered webhook",
      eventTriggers: [{ kind: "webhook" }],
      missedRunGraceMinutes: 60,
    })
    const { deps, prompts } = fakeDeps({ store })
    const { io, value } = fakeIo()
    const tick = () => pollGithubOnce({ ...deps, now: () => NOW }, value, () => [])

    io.events = [repoEvent("100", "IssuesEvent", { action: "opened", issue: { number: 1 } })]
    expect(await tick()).toBe(0)
    expect(await tick()).toBe(0)

    io.etag = "e2"
    io.events = [
      repoEvent("103", "ReleaseEvent", {
        action: "published",
        release: { tag_name: "v1.2.0", html_url: "https://x/r" },
      }),
      repoEvent("102", "PushEvent", { ref: "refs/heads/main" }),
      repoEvent("99", "IssuesEvent", {
        action: "opened",
        issue: { number: 7, html_url: "https://github.com/org/repo/issues/7" },
      }),
      ...io.events,
    ]
    expect(await tick()).toBe(2)
    await vi.waitFor(() => {
      expect(prompts).toHaveLength(2)
      expect(store.runsFor(triage.id)).toHaveLength(1)
      expect(store.runsFor(release.id)).toHaveLength(1)
    })
    expect(prompts.join("\n")).toContain("issues.opened org/repo#7 by alice")
    expect(prompts.join("\n")).toContain("release.published org/repo v1.2.0")
    expect(store.runsFor(triage.id)[0]).toMatchObject({ trigger: "event" })
    expect(store.runsFor(release.id)).toHaveLength(1)

    io.etag = "e3"
    expect(await tick()).toBe(0)
    const restarted = fakeDeps({ store })
    expect(await pollGithubOnce({ ...restarted.deps, now: () => NOW }, value, () => [])).toBe(0)
  })

  it("fires pr_review_requested for PRs newly asking for my review, scoped by the routine's GitHub repo", async () => {
    const store = await tempStore()
    await store.create({
      name: "review desk",
      prompt: "Prepare the review",
      eventTriggers: [{ kind: "pr_review_requested" }],
      missedRunGraceMinutes: 60,
    })
    await store.create({
      name: "other repo",
      repo: REPO,
      prompt: "x",
      eventTriggers: [{ kind: "pr_review_requested" }],
      missedRunGraceMinutes: 60,
    })
    const { deps, prompts } = fakeDeps({ store })
    const { io, value } = fakeIo("someone/else")
    const tick = () => pollGithubOnce({ ...deps, now: () => NOW }, value, () => [])

    io.review = [pr("https://github.com/org/repo/pull/1")]
    expect(await tick()).toBe(0)
    io.review = [pr("https://github.com/org/repo/pull/1"), pr("https://github.com/org/repo/pull/2")]
    expect(await tick()).toBe(1)
    expect(await tick()).toBe(0)
    await vi.waitFor(() => expect(prompts).toHaveLength(1))
    expect(prompts[0]).toContain("pr_review_requested org/repo#2 on feat/x")
  })

  it("fires ci_failed for my PRs outside Rove on each new failing head, not for PRs a session tracks", async () => {
    const store = await tempStore()
    await store.create({
      name: "pr watch",
      prompt: "Fix CI",
      eventTriggers: [{ kind: "ci_failed" }],
      missedRunGraceMinutes: 60,
    })
    const { deps } = fakeDeps({ store })
    const { io, value } = fakeIo()
    const tracked = [{ repo: REPO, prStatus: { url: "https://github.com/org/repo/pull/9" } } as DaemonTask]
    const tick = () => pollGithubOnce({ ...deps, now: () => NOW }, value, () => tracked)
    const failing = (url: string, sha: string) =>
      pr(url, { headRefOid: sha, commits: { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] } })

    io.mine = []
    expect(await tick()).toBe(0)
    io.mine = [
      failing("https://github.com/org/repo/pull/3", "aaa"),
      failing("https://github.com/org/repo/pull/9", "bbb"),
    ]
    expect(await tick()).toBe(1)
    expect(await tick()).toBe(0)
    io.mine = [failing("https://github.com/org/repo/pull/3", "ccc")]
    expect(await tick()).toBe(1)
  })

  it("fires ci_failed once per head commit, though the checks run again or the PR leaves the results for a while", async () => {
    const store = await tempStore()
    await store.create({
      name: "pr watch",
      prompt: "Fix CI",
      eventTriggers: [{ kind: "ci_failed" }],
      missedRunGraceMinutes: 60,
    })
    const { deps } = fakeDeps({ store })
    const { io, value } = fakeIo()
    const tick = () => pollGithubOnce({ ...deps, now: () => NOW }, value, () => [])
    const at = (state: string, headRefOid = "aaa") =>
      pr("https://github.com/org/repo/pull/3", {
        headRefOid,
        commits: { nodes: [{ commit: { statusCheckRollup: { state } } }] },
      })
    const fired: number[] = []
    for (io.mine of [[], [at("FAILURE")], [at("PENDING")], [at("FAILURE")], [], [at("FAILURE")], [at("FAILURE", "b")]])
      fired.push(await tick())
    expect(fired).toEqual([0, 1, 0, 0, 0, 0, 1])
  })

  it.each([
    ["open", {}],
    ["archived", { archived: true }],
    ["being deleted", { deletion: { phase: "pending" } }],
    ["on an ssh repo, where PRs are not polled", { repo: "ssh://host/repo", prStatus: undefined }],
  ])("a red check starts one run when the session with the PR is %s, also once it is open again", async (_, state) => {
    const store = await tempStore()
    await store.create({
      name: "pr watch",
      prompt: "Fix CI",
      eventTriggers: [{ kind: "ci_failed" }],
      missedRunGraceMinutes: 60,
    })
    const { deps } = fakeDeps({ store })
    const { io, value } = fakeIo()
    const url = "https://github.com/org/repo/pull/3"
    const observed = new Map()
    const look = async (checkState: string, rollup: string, over: object) => {
      const status = { provider: "github", lifecycle: "open", checkState, number: 3, url, headSha: "aaa" }
      const polled = "prStatus" in over ? {} : { status }
      const sessionPrs = [{ url, addedAt: "", ...polled }]
      const task = {
        id: "t1",
        repo: REPO,
        branch: "feat/x",
        prStatus: status,
        sessionPrs,
        ...over,
      } as unknown as DaemonTask
      io.mine = [
        pr(url, { headRefOid: "aaa", commits: { nodes: [{ commit: { statusCheckRollup: { state: rollup } } }] } }),
      ]
      const own = extractPrTriggerEvents(observed, [task]).length
      return own + (await pollGithubOnce({ ...deps, now: () => NOW }, value, () => [task]))
    }
    expect(await look("pending", "PENDING", state)).toBe(0)
    expect(await look("failing", "FAILURE", state)).toBe(1)
    expect(await look("failing", "FAILURE", "archived" in state ? {} : state)).toBe(0)
  })

  it("leaves a routine alone while real GitHub webhook deliveries reach it", async () => {
    const store = await tempStore()
    const routine = await store.create({
      name: "hooked",
      prompt: "x",
      eventTriggers: [{ kind: "pr_review_requested" }],
      missedRunGraceMinutes: 60,
    })
    const { deps } = fakeDeps({ store })
    const { io, value } = fakeIo()
    noteGithubWebhookDelivery(routine.id, NOW)
    await pollGithubOnce({ ...deps, now: () => NOW }, value, () => [])
    expect(io.calls).toEqual([])
  })
})
