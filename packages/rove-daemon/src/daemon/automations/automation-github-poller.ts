import { execFile } from "node:child_process"
import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { ROVE_STATE_DIR_BASENAME, readRoveHomeDirEnv } from "../../compat-env.ts"
import type { Automation, DaemonTask } from "../contracts/contracts.ts"
import { logDaemonError, logDaemonInfo } from "../infra/crash-log.ts"
import { writeJsonAtomic } from "../infra/json-file.ts"
import { spawnGh } from "../pr/pr-gh-runner.ts"
import { githubRepoFromRemotes, parseGhApiInclude } from "../pr/pr-repo-cache.ts"
import { startTicker } from "../runtime/ticker.ts"
import { gitBinary } from "../worktree/git-binary.ts"
import type { AutomationEventTrigger, AutomationTriggerEvent } from "./automation-event-contracts.ts"
import { matchEventTrigger } from "./automation-event-contracts.ts"
import { webhookMatchesTriggers } from "./automation-events.ts"
import { type RunnerDeps, runAutomationOnce } from "./automation-runner.ts"

export const DEFAULT_GITHUB_POLL_MS = 60_000
const GH_TIMEOUT_MS = 20_000
const WEBHOOK_LIVE_MS = 7 * 86_400_000
const CATCH_UP_MS = 86_400_000
const SEEN_MAX = 500
const ACCOUNT_KINDS = new Set(["pr_review_requested", "ci_failed"])
const FAILING_ROLLUP = new Set(["FAILURE", "ERROR"])

const SEARCH_QUERY = `query {
  review: search(query: "is:pr is:open archived:false review-requested:@me", type: ISSUE, first: 50) {
    nodes { ... on PullRequest { url number headRefName repository { nameWithOwner } } }
  }
  mine: search(query: "is:pr is:open archived:false author:@me", type: ISSUE, first: 50) {
    nodes { ... on PullRequest { url number headRefName headRefOid repository { nameWithOwner }
      commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } } }
  }
}`

export interface GithubPollState {
  repos?: Record<string, { seen: string[]; etag?: string }>
  reviews?: string[]
  failing?: Record<string, string>
  webhooks?: Record<string, number>
}

export interface GithubPollerIo {
  readonly gh: (args: readonly string[]) => Promise<string | undefined>
  readonly slugOf: (repoPath: string) => Promise<string | undefined>
  readonly load: () => Promise<GithubPollState>
  readonly save: (state: GithubPollState) => Promise<void>
}

function pollsRepo(t: AutomationEventTrigger): boolean {
  return t.kind === "issue_opened" || (t.kind === "webhook" && Boolean(t.filter?.event))
}

const webhookDeliveries = new Map<string, number>()

export function noteGithubWebhookDelivery(automationId: string, at = Date.now()): void {
  webhookDeliveries.set(automationId, at)
}

export function wantsGithubPoll(automation: Automation): boolean {
  return Boolean(
    automation.enabled &&
      automation.eventTriggers?.some((t) => ACCOUNT_KINDS.has(t.kind) || (automation.repo && pollsRepo(t))),
  )
}

interface PolledEvent {
  readonly slug: string
  readonly event: AutomationTriggerEvent
  readonly body?: string
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v !== "" ? v : undefined
}

interface EventPayload {
  readonly action?: unknown
  readonly ref?: unknown
  readonly ref_type?: unknown
  readonly number?: unknown
  readonly pull_request?: { readonly number?: unknown; readonly head?: { readonly ref?: unknown } }
  readonly issue?: { readonly number?: unknown; readonly html_url?: unknown }
  readonly release?: { readonly html_url?: unknown; readonly tag_name?: unknown }
}

function snake(type: string): string {
  return type
    .replace(/Event$/, "")
    .replace(/([a-z])([A-Z])/g, "$1_$2")
    .toLowerCase()
}

export function repoEventToTrigger(slug: string, raw: Record<string, unknown>): PolledEvent | undefined {
  const type = str(raw.type)
  if (!type) return undefined
  const payload = (raw.payload ?? {}) as EventPayload
  const name = snake(type)
  const action = str(payload.action) ?? (name === "create" || name === "delete" ? str(payload.ref_type) : undefined)
  const ref = str(payload.ref)
  const branch =
    str(payload.pull_request?.head?.ref) ??
    (ref?.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : payload.ref_type === "branch" ? ref : undefined)
  const number = payload.issue?.number ?? payload.pull_request?.number ?? payload.number
  const url =
    str(payload.issue?.html_url) ??
    str(payload.release?.html_url) ??
    (typeof number === "number" && name.startsWith("pull_request")
      ? `https://github.com/${slug}/pull/${number}`
      : undefined)
  const tag = str(payload.release?.tag_name) ?? (payload.ref_type === "tag" ? ref : undefined)
  const actor = str((raw.actor as Record<string, unknown> | undefined)?.login)
  const summary = [
    action ? `${name}.${action}` : name,
    typeof number === "number" ? `${slug}#${number}` : slug,
    tag,
    actor ? `by ${actor}` : undefined,
    url,
  ]
    .filter(Boolean)
    .join(" ")
  return {
    slug,
    event: {
      name,
      ...(action ? { action } : {}),
      ...(branch ? { branch } : {}),
      ...(url ? { url } : {}),
      ...(tag ? { detail: tag } : {}),
      summary,
    },
    body: JSON.stringify({ ...payload, ...(action ? { action } : {}) }),
  }
}

async function pollRepo(io: GithubPollerIo, state: GithubPollState, slug: string, now: number): Promise<PolledEvent[]> {
  const prev = state.repos?.[slug]
  const args = ["api", "-i", `repos/${slug}/events?per_page=100`]
  if (prev?.etag) args.push("-H", `If-None-Match: ${prev.etag}`)
  const res = parseGhApiInclude((await io.gh(args)) ?? "")
  if (!res || res.status === 304 || !Array.isArray(res.body)) return []
  const rows = (res.body as Record<string, unknown>[]).filter((r) => str(r.id))
  const seen = new Set(prev?.seen)
  state.repos = {
    ...state.repos,
    [slug]: {
      seen: [...new Set([...rows.map((r) => String(r.id)), ...seen])].slice(0, SEEN_MAX),
      ...(res.etag ? { etag: res.etag } : {}),
    },
  }
  if (!prev) return []
  return rows
    .filter((r) => !seen.has(String(r.id)) && now - Date.parse(String(r.created_at ?? "")) < CATCH_UP_MS)
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
    .flatMap((r) => repoEventToTrigger(slug, r) ?? [])
}

type PrNode = {
  url?: unknown
  number?: unknown
  headRefName?: unknown
  headRefOid?: unknown
  repository?: { nameWithOwner?: unknown }
  commits?: { nodes?: { commit?: { statusCheckRollup?: { state?: unknown } | null } }[] }
}

function nodesOf(parsed: unknown, key: string): PrNode[] | undefined {
  const nodes = (parsed as { data?: Record<string, { nodes?: unknown }> })?.data?.[key]?.nodes
  return Array.isArray(nodes) ? (nodes as PrNode[]).filter((n) => str(n?.url)) : undefined
}

function prEvent(kind: "pr_review_requested" | "ci_failed", action: string, pr: PrNode): PolledEvent {
  const slug = String(pr.repository?.nameWithOwner ?? "").toLowerCase()
  const branch = str(pr.headRefName)
  const sha = str(pr.headRefOid)
  const url = String(pr.url)
  return {
    slug,
    event: {
      kind,
      name: kind,
      action,
      ...(branch ? { branch } : {}),
      url,
      summary: `${kind} ${slug}#${pr.number}${branch ? ` on ${branch}` : ""}${sha ? ` (${sha.slice(0, 7)})` : ""} ${url}`,
    },
  }
}

function trackedPrUrls(tasks: readonly DaemonTask[]): Set<string> {
  const urls = new Set<string>()
  for (const task of tasks) {
    if (task.prStatus?.url) urls.add(task.prStatus.url.toLowerCase())
    for (const extra of task.extraRepos ?? []) if (extra.prStatus?.url) urls.add(extra.prStatus.url.toLowerCase())
    for (const pr of task.sessionPrs ?? []) urls.add(pr.url.toLowerCase())
  }
  return urls
}

async function pollAccount(
  io: GithubPollerIo,
  state: GithubPollState,
  tracked: Set<string>,
  want: { review: boolean; ci: boolean },
): Promise<PolledEvent[]> {
  const out = await io.gh(["api", "graphql", "-f", `query=${SEARCH_QUERY}`])
  let parsed: unknown
  try {
    parsed = JSON.parse(out ?? "")
  } catch {
    return []
  }
  const events: PolledEvent[] = []
  const review = nodesOf(parsed, "review")
  if (review && want.review) {
    const seen = state.reviews ? new Set(state.reviews) : undefined
    if (seen)
      for (const pr of review)
        if (!seen.has(String(pr.url))) events.push(prEvent("pr_review_requested", "review_requested", pr))
    state.reviews = review.map((pr) => String(pr.url))
  }
  const mine = nodesOf(parsed, "mine")
  if (mine && want.ci) {
    const prev = state.failing
    const failed = new Map(Object.entries(prev ?? {}))
    for (const pr of mine) {
      if (!FAILING_ROLLUP.has(String(pr.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state ?? ""))) continue
      const url = String(pr.url)
      const sha = str(pr.headRefOid) ?? ""
      failed.delete(url)
      failed.set(url, sha)
      if (prev && prev[url] !== sha && !tracked.has(url.toLowerCase())) events.push(prEvent("ci_failed", "failing", pr))
    }
    state.failing = Object.fromEntries([...failed].slice(-SEEN_MAX))
  }
  return events
}

function matchingKind(
  automation: Automation,
  polled: PolledEvent,
  scope: string | undefined,
): AutomationEventTrigger["kind"] | undefined {
  if (scope && scope !== polled.slug) return undefined
  const triggers = automation.eventTriggers ?? []
  if (polled.body !== undefined) {
    if (!scope) return undefined
    return triggers.find((t) => pollsRepo(t) && webhookMatchesTriggers([t], polled.event, polled.body ?? ""))?.kind
  }
  return triggers.find((t) => matchEventTrigger(t, polled.event))?.kind
}

export async function pollGithubOnce(
  deps: RunnerDeps,
  io: GithubPollerIo,
  tasks: () => readonly DaemonTask[],
): Promise<number> {
  const now = (deps.now ?? Date.now)()
  const state = await io.load()
  state.webhooks = Object.fromEntries(
    Object.entries({ ...state.webhooks, ...Object.fromEntries(webhookDeliveries) }).filter(
      ([, at]) => now - at <= WEBHOOK_LIVE_MS,
    ),
  )
  const routines = deps.store
    .list()
    .filter(wantsGithubPoll)
    .filter((a) => now - (state.webhooks?.[a.id] ?? 0) > WEBHOOK_LIVE_MS)
  const scopes = new Map<string, string | undefined>()
  for (const a of routines) scopes.set(a.id, a.repo ? await io.slugOf(a.repo) : undefined)

  const slugs = new Set<string>()
  for (const a of routines) {
    const slug = scopes.get(a.id)
    if (slug && a.eventTriggers?.some(pollsRepo)) slugs.add(slug)
  }
  const kinds = new Set(routines.flatMap((a) => a.eventTriggers?.map((t) => t.kind) ?? []))
  const want = { review: kinds.has("pr_review_requested"), ci: kinds.has("ci_failed") }
  if (!want.review) state.reviews = undefined
  if (!want.ci) state.failing = undefined
  state.repos = Object.fromEntries(Object.entries(state.repos ?? {}).filter(([slug]) => slugs.has(slug)))

  const polled: PolledEvent[] = []
  if (want.review || want.ci) polled.push(...(await pollAccount(io, state, trackedPrUrls(tasks()), want)))
  for (const slug of slugs) polled.push(...(await pollRepo(io, state, slug, now)))
  await io.save(state)

  let fired = 0
  for (const item of polled) {
    for (const automation of routines) {
      const kind = matchingKind(automation, item, scopes.get(automation.id))
      if (!kind || deps.stopped?.()) continue
      fired++
      const event = { ...item.event, kind, ...(automation.repo ? { repo: automation.repo } : {}) }
      logDaemonInfo("automation-github", `${automation.name}: ${event.summary}`)
      void runAutomationOnce(deps, automation, { scheduledFor: now, trigger: "event", event }).catch((err) =>
        logDaemonError("automation-github", err),
      )
    }
  }
  return fired
}

export function defaultGithubPollStatePath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "automation-github.json")
}

function runGh(args: readonly string[]): Promise<string | undefined> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), GH_TIMEOUT_MS)
  return spawnGh(args, homedir(), controller.signal)
    .then((res) => (res.status === 0 || args.includes("-i") ? res.stdout : undefined))
    .finally(() => clearTimeout(timer))
}

function gitRemoteSlug(repoPath: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(
      gitBinary(),
      ["config", "--get-regexp", "^remote\\..*\\.(url|gh-resolved)$"],
      { cwd: repoPath, timeout: GH_TIMEOUT_MS },
      (err, stdout) => resolve(err ? undefined : githubRepoFromRemotes(String(stdout))),
    )
  })
}

export function defaultGithubPollerIo(path = defaultGithubPollStatePath()): GithubPollerIo {
  return {
    gh: runGh,
    slugOf: gitRemoteSlug,
    load: async () => {
      try {
        return JSON.parse(await readFile(path, "utf8")) as GithubPollState
      } catch {
        return {}
      }
    },
    save: (state) => writeJsonAtomic(path, state),
  }
}

export function startGithubEventPoller(
  deps: RunnerDeps,
  tasks: () => readonly DaemonTask[],
  tickMs = DEFAULT_GITHUB_POLL_MS,
  io: GithubPollerIo = defaultGithubPollerIo(),
): () => Promise<void> {
  let stopped = false
  const stop = startTicker({
    name: "automation-github",
    tickMs,
    immediate: true,
    gate: () => deps.store.list().some(wantsGithubPoll),
    run: () => pollGithubOnce({ ...deps, stopped: () => stopped }, io, tasks),
  })
  return () => {
    stopped = true
    return stop()
  }
}
