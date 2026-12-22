import type { LandPr } from "@sma1lboy/rove-daemon/daemon/contracts/land-contracts.ts"

export type { LandPr }

type Translate = (key: string, params?: Record<string, string | number>) => string

const NAMED_FILES = 6

export function landFiles(files: readonly string[] | undefined): string {
  const all = files ?? []
  if (all.length === 0) return "?"
  const more = all.length - NAMED_FILES
  return all.slice(0, NAMED_FILES).join(", ") + (more > 0 ? ` +${more}` : "")
}

const KEEPS = {
  uncommitted: "worktrees.land.confirmKeepsUncommitted",
  ignored: "worktrees.land.confirmKeepsIgnored",
  shared: "worktrees.land.confirmKeepsShared",
} as const

interface Landing {
  readonly landedOn: string
  readonly branch?: string
  readonly ahead?: number
  readonly keeps?: { readonly why: keyof typeof KEEPS; readonly files?: readonly string[] }
}

const UNREAD: Readonly<Record<string, string>> = {
  "missing-binary": "worktrees.land.prUnreadNoGh",
  auth: "worktrees.land.prUnreadAuth",
}

export function landPrText(t: Translate, pr: LandPr): string {
  const number = pr.number ?? "?"
  if (pr.repo) return `${pr.repo}: ${landPrText(t, { ...pr, repo: undefined })}`
  if (pr.state === "open") return t("worktrees.land.prOpen", { number })
  if (pr.state === "unread") return t(UNREAD[pr.reason ?? ""] ?? "worktrees.land.prUnread")
  return pr.newCommits === undefined
    ? t("worktrees.land.prMerged", { number, base: pr.base ?? "?" })
    : t("worktrees.land.prMergedSince", { number, count: pr.newCommits })
}

type LandingRepo = Landing & { readonly name: string; readonly status: string }

export function landConfirmText(
  t: Translate,
  pf: Landing & { readonly repos?: readonly LandingRepo[]; readonly prs?: readonly LandPr[] },
  branch: string,
): string {
  return [mergeText(t, pf, branch), ...(pf.prs ?? []).map((pr) => landPrText(t, pr))].join("\n\n")
}

function mergeText(t: Translate, pf: Landing & { readonly repos?: readonly LandingRepo[] }, branch: string): string {
  if (pf.repos && pf.repos.length > 1)
    return pf.repos
      .filter((repo) => repo.status === "ready")
      .map((repo) => `${repo.name}: ${mergeText(t, { ...repo, repos: undefined }, repo.branch ?? branch)}`)
      .join("\n\n")
  const params = { branch, landedOn: pf.landedOn, commits: pf.ahead ?? "?" }
  if (pf.keeps) return t(KEEPS[pf.keeps.why], { ...params, files: landFiles(pf.keeps.files) })
  return t(pf.ahead === 1 ? "worktrees.land.confirmBodyOne" : "worktrees.land.confirmBody", params)
}

export function landRefusalText(
  t: Translate,
  pf: {
    readonly refusal: string
    readonly branch?: string
    readonly landedOn?: string
    readonly dirtyFiles?: readonly string[]
    readonly baseDir?: string
    readonly message?: string
  },
  branchLabel: string,
): string {
  if (pf.refusal === "MAIN_CHECKOUT_DIRTY") {
    return pf.dirtyFiles?.length && pf.baseDir
      ? t("worktrees.land.dirtyBaseAt", { dir: pf.baseDir, files: landFiles(pf.dirtyFiles) })
      : t("worktrees.land.dirtyBase")
  }
  const key = `worktrees.land.refusal.${pf.refusal}`
  const text = t(key, {
    branch: pf.branch ?? branchLabel,
    landedOn: pf.landedOn ?? "",
    files: landFiles(pf.dirtyFiles),
  })
  return text === key ? t("worktrees.land.failed", { error: pf.message ?? pf.refusal }) : text
}
