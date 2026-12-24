import {
  type ProjectIntent,
  projectRejection,
  rejectionReason,
} from "@sma1lboy/rove-core/state/repos/project-eligibility.ts"
import { addSavedRepo, isGitRepo, removeSavedRepo, storedRepos } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { normalizeMainRepo } from "./core-helpers.ts"

export class ProjectCoordinator {
  ensure(repo: string): string {
    const saved = this.ensureIfEligible(repo, "explicit")
    if (saved) return saved
    const { repo: normalizedRepo } = normalizeMainRepo(repo)
    const rejected = projectRejection(normalizedRepo, isGitRepo, "explicit") ?? "notGitRepo"
    throw new Error(`cannot add ${normalizedRepo} as a project: ${rejectionReason(rejected)}`)
  }

  ensureIfEligible(repo: string, intent: ProjectIntent = "derived"): string | null {
    const { repo: normalizedRepo, key } = normalizeMainRepo(repo)
    if (storedRepos().some((saved) => normalizeMainRepo(saved).key === key)) return normalizedRepo
    if (projectRejection(normalizedRepo, isGitRepo, intent)) return null
    addSavedRepo(normalizedRepo, { intent: "explicit" })
    return normalizedRepo
  }

  forget(repo: string): void {
    if (!repo) throw new Error("forgetProject: repo is required")
    const key = normalizeMainRepo(repo).key
    for (const saved of storedRepos()) {
      if (normalizeMainRepo(saved).key === key) removeSavedRepo(saved)
    }
  }
}
