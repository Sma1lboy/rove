import { createStore } from "../store.ts"
import type { NewSessionStart } from "../ui.ts"

export type IssuesSource = "issues" | "reviews"
export const issuesSource = createStore<IssuesSource>("issues")

export interface ReviewPr {
  readonly repo: string
  readonly nameWithOwner: string
  readonly number: number
  readonly title: string
  readonly url: string
  readonly author?: string
  readonly isDraft: boolean
  readonly createdAt: string
  readonly updatedAt: string
  readonly additions: number
  readonly deletions: number
  readonly headRef: string
  readonly baseRef: string
  readonly fork: boolean
  readonly checks?: "passing" | "failing" | "pending"
}

export interface ReviewQueueReply {
  readonly prs: readonly ReviewPr[]
  readonly other: number
  readonly reason?: "missing" | "unauthenticated" | "failed"
}

export function reviewSeed(pr: ReviewPr, ref: string, prompt: string): NewSessionStart {
  return { repo: pr.repo, baseBranch: ref, prompt, worktree: true }
}
