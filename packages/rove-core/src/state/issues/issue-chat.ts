import type { Issue } from "@sma1lboy/rove-daemon/daemon/stores/issues-store.ts"
import {
  issueProjectPrompt as buildIssueProjectPrompt,
  issueWorktreePrompt as buildIssueWorktreePrompt,
} from "@sma1lboy/rove-daemon/prompts/issue-prompts.ts"
import { ROVE_PRODUCT_NAME } from "../../product.ts"

export { nextPlaceholderIndex, withImagePlaceholders } from "../../lib/pure/attachment-placeholders.ts"

export type IssueChatPlacement = "worktree" | "project"

function displayProductName(): string {
  return ROVE_PRODUCT_NAME.charAt(0).toUpperCase() + ROVE_PRODUCT_NAME.slice(1)
}

export const ISSUE_CHAT_PLACEMENTS: readonly IssueChatPlacement[] = ["worktree", "project"]

export function issueChatTaskTitle(issue: Issue): string {
  return `#${issue.id} ${issue.title}`
}

export function issueWorktreePrompt(issue: Issue, api = "rove api"): string {
  return buildIssueWorktreePrompt(issue, api, displayProductName())
}

export function issueProjectPrompt(issue: Issue, api = "rove api"): string {
  return buildIssueProjectPrompt(issue, api)
}
