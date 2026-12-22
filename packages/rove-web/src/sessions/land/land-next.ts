import { type LandPr, landFiles, landRefusalText } from "@sma1lboy/rove-core/lib/pure/land-refusal.ts"
import { t } from "../../i18n/index.ts"
import { tc } from "../../shell/tui-copy.ts"

export interface LandPreflight {
  readonly landedOn: string
  readonly ahead?: number
  readonly refusal?: string
  readonly message?: string
  readonly landed?: true
  readonly branch?: string
  readonly baseDir?: string
  readonly dirtyFiles?: readonly string[]
  readonly conflicts?: readonly string[]
  readonly repos?: readonly (Pick<LandPreflight, "keeps"> & {
    readonly name: string
    readonly status: string
    readonly landedOn: string
  })[]
  readonly prs?: readonly LandPr[]
  readonly keeps?: { readonly why: "uncommitted" | "ignored" | "shared"; readonly files?: readonly string[] }
}

export type LandStep = "landConflicts" | "commit" | "again" | "archive"

export interface LandNext {
  readonly title: string
  readonly body: string
  readonly label: string
  readonly step: LandStep
}

export const landText = (key: string, params?: Record<string, string | number>): string => {
  const own = key.replace(/^worktrees\./, "")
  const text = tc("worktrees", own, params)
  return text === own ? key : text
}

const KEPT = { uncommitted: "land.keptUncommitted", ignored: "land.keptIgnored", shared: "land.keptShared" } as const

export function keptText(probe: LandPreflight, reason: string | undefined): string {
  if (!probe.keeps || (probe.repos?.length ?? 0) > 1)
    return tc("worktrees", "land.worktreeKept", { reason: reason ?? "?" })
  return t(KEPT[probe.keeps.why], { files: landFiles(probe.keeps.files) })
}

export function landRemoves(probe: LandPreflight): boolean {
  const repos = probe.repos ?? []
  return repos.length > 1 ? repos.some((repo) => repo.status === "ready" && !repo.keeps) : !probe.keeps
}

export function landNext(probe: LandPreflight, branch: string): LandNext | null {
  const { landedOn } = probe
  const merged = (probe.repos?.length ?? 0) > 1 ? undefined : probe.prs?.find((pr) => pr.newCommits === 0)
  if (merged) {
    const title = t("land.prMergedTitle")
    const body = t("land.prMergedNothing", { number: merged.number ?? "?" })
    const files =
      probe.refusal === "EMPTY_BRANCH_DIRTY_WORKTREE"
        ? probe.dirtyFiles
        : probe.keeps?.why === "uncommitted"
          ? probe.keeps.files
          : undefined
    if (!files) return { title, body, label: t("files.stripArchive"), step: "archive" }
    const left = t("land.prMergedUncommitted", { files: landFiles(files) })
    return { title, body: `${body}\n\n${left}`, label: t("files.stripCommit"), step: "commit" }
  }
  if (probe.conflicts) {
    const ahead = tc("worktrees", "land.conflictAhead", { branch, landedOn, files: landFiles(probe.conflicts) })
    return {
      title: t("land.conflictTitle"),
      body: `${ahead}\n\n${t("land.conflictNext", { landedOn })}`,
      label: t("files.stripConflicts"),
      step: "landConflicts",
    }
  }
  if (probe.landed && (!probe.refusal || probe.refusal === "EMPTY_BRANCH")) {
    const body = t("land.landedBody", { branch, landedOn })
    return { title: t("land.landedTitle"), body, label: t("files.stripArchive"), step: "archive" }
  }
  if (!probe.refusal) return null
  const body = landRefusalText(landText, { ...probe, refusal: probe.refusal }, branch)
  if (probe.refusal === "EMPTY_BRANCH_DIRTY_WORKTREE")
    return { title: t("land.commitTitle"), body, label: t("files.stripCommit"), step: "commit" }
  if (probe.refusal === "MAIN_CHECKOUT_DIRTY")
    return { title: t("land.baseTitle"), body, label: t("land.again"), step: "again" }
  return null
}
