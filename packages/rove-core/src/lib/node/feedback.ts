import { arch, platform, release } from "node:os"
import { getGlobalDefaultVendor } from "../../state/prefs/vendor-prefs.ts"
import { DEFAULT_TASK_VENDOR } from "../../types/task.ts"
import { CURRENT_VERSION, owningNpmPrefix, repoSlug } from "../../version.ts"
import { type RunResult, runAsync } from "./process/run-async.ts"

export const FEEDBACK_KINDS = ["bug", "idea", "question"] as const
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number]
export const DEFAULT_FEEDBACK_KIND: FeedbackKind = "bug"

const KIND_LABEL: Record<FeedbackKind, string> = { bug: "bug", idea: "enhancement", question: "question" }

const MAX_PREFILL_BODY = 4000

const GH_TIMEOUT_MS = 60_000

type FeedbackDeps = {
  run: (cmd: string, args: readonly string[], opts: { input: string; timeoutMs: number }) => Promise<RunResult>
  repoSlug: () => string | null
  env: () => string
}

export type SubmitFeedbackInput = {
  title: string
  body: string
  kind?: FeedbackKind
}

export type SubmitFeedbackResult =
  | { filed: true; url: string; number: number }
  | { filed: false; url: string; hint: string }

export function isFeedbackKind(value: string): value is FeedbackKind {
  return (FEEDBACK_KINDS as readonly string[]).includes(value)
}

function installKind(): string {
  if (import.meta.url.includes("/$bunfs/") || import.meta.url.includes("B:\\~BUN")) return "compiled binary"
  return owningNpmPrefix() ? "npm global" : "source or bun"
}

function defaultEngineId(): string {
  try {
    return getGlobalDefaultVendor() ?? DEFAULT_TASK_VENDOR
  } catch {
    return DEFAULT_TASK_VENDOR
  }
}

export function environmentBlock(): string {
  return [
    "---",
    "Reported from Rove:",
    `- rove: ${CURRENT_VERSION}`,
    `- os: ${platform()} ${release()} (${arch()})`,
    `- install: ${installKind()}`,
    `- default engine: ${defaultEngineId()}`,
  ].join("\n")
}

function normalizeText(value: string, label: string): string {
  const trimmed = value.trim()
  if (!trimmed) throw new Error(`${label} is required`)
  return trimmed
}

export function issueCreateArgv(slug: string, title: string, kind: FeedbackKind): string[] {
  return ["issue", "create", "-R", slug, "--title", title, "--label", KIND_LABEL[kind], "--body-file", "-"]
}

export function newIssueUrl(slug: string, title: string, body: string, kind: FeedbackKind): string {
  const prefilled = body.length > MAX_PREFILL_BODY ? `${body.slice(0, MAX_PREFILL_BODY)}\n\n[truncated]` : body
  const query = new URLSearchParams({ title, body: prefilled, labels: KIND_LABEL[kind] })
  return `https://github.com/${slug}/issues/new?${query.toString()}`
}

const ISSUE_URL = /https:\/\/\S+\/issues\/(\d+)/

export async function submitFeedback(
  input: SubmitFeedbackInput,
  deps: Partial<FeedbackDeps> = {},
): Promise<SubmitFeedbackResult> {
  const title = normalizeText(input.title, "feedback title")
  const kind = input.kind ?? DEFAULT_FEEDBACK_KIND
  const body = `${normalizeText(input.body, "feedback body")}\n\n${(deps.env ?? environmentBlock)()}`
  const slug = (deps.repoSlug ?? repoSlug)()
  if (!slug) throw new Error("package repository is not a GitHub repository")

  const fallback = (why: string): SubmitFeedbackResult => ({
    filed: false,
    url: newIssueUrl(slug, title, body, kind),
    hint: `${why} Run \`gh auth login\` to file from here, or open the link to file it in your browser.`,
  })

  const result = await (deps.run ?? runAsync)("gh", issueCreateArgv(slug, title, kind), {
    input: body,
    timeoutMs: GH_TIMEOUT_MS,
  })
  if (result.error) return fallback(`Could not run gh (${result.error}).`)
  if (!result.ok) {
    const detail = result.stderr.trim()
    return fallback(`gh could not create the issue${detail ? ` (${detail})` : ""}.`)
  }
  const match = result.stdout.match(ISSUE_URL)
  if (!match?.[1]) return fallback("gh did not print the new issue's URL.")
  return { filed: true, url: match[0], number: Number(match[1]) }
}
