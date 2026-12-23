import type { LandResult, PublishedRepo } from "@sma1lboy/rove-daemon/daemon/contracts/land-contracts.ts"

type Translate = (key: string, params?: Record<string, string | number>) => string

const WHY = /rejected|denied|fatal:|error:/i

function reasonLine(text: string | undefined): string {
  const lines = (text ?? "").split("\n").flatMap((line) => line.trim() || [])
  return lines.find((line) => WHY.test(line)) ?? lines[0] ?? "?"
}

export interface PublishedText {
  readonly summary: string
  readonly lines: readonly string[]
  readonly failed: boolean
}

export function publishedReposText(t: Translate, repos: readonly PublishedRepo[]): PublishedText {
  const lines = repos.map(({ name, pushed, pr, prError, error, unchanged }) => {
    if (unchanged) return t("worktrees.land.publishedRepoSame", { name })
    if (!pushed) return t("worktrees.land.publishedRepoFailed", { name, reason: reasonLine(error) })
    if (pr) return t("worktrees.land.publishedRepoPr", { name, url: pr.url })
    return t("worktrees.land.publishedRepoNoPr", { name, reason: reasonLine(prError) })
  })
  return {
    summary: t("worktrees.land.publishedRepos", {
      pushed: repos.filter((repo) => repo.pushed).length,
      count: repos.length,
    }),
    lines,
    failed: repos.some((repo) => !repo.unchanged && !repo.pr),
  }
}

export type Landed = Pick<LandResult, "landedOn" | "commit"> & {
  readonly repos?: readonly { readonly name: string; readonly status: string }[]
}

export function landedText(t: Translate, res: Landed, branch: string): string {
  const landed = (res.repos ?? []).filter((repo) => repo.status === "landed")
  if (landed.length > 1)
    return t("worktrees.land.doneRepos", { count: landed.length, names: landed.map((repo) => repo.name).join(", ") })
  return t("worktrees.land.done", { branch, landedOn: res.landedOn, commit: res.commit.slice(0, 8) })
}
