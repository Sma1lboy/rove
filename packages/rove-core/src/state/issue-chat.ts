import type { Issue } from "@sma1lboy/rove-daemon/daemon/issues-store"
import {
  issueProjectPrompt as buildIssueProjectPrompt,
  issueWorktreePrompt as buildIssueWorktreePrompt,
} from "@sma1lboy/rove-daemon/prompts/issue-prompts"
import { attachmentLabel } from "../lib/attachments"
import { ROVE_PRODUCT_NAME } from "../product.ts"

export type IssueChatPlacement = "worktree" | "project"

function displayProductName(): string {
  return ROVE_PRODUCT_NAME.charAt(0).toUpperCase() + ROVE_PRODUCT_NAME.slice(1)
}

export function nextPlaceholderIndex(body: string): number {
  let max = -1
  for (const m of body.matchAll(/^(?:images|pdf|files)\[(\d+)\]:/gm)) {
    const n = Number.parseInt(m[1] as string, 10)
    if (n > max) max = n
  }
  return max + 1
}

export function withImagePlaceholders(body: string, paths: readonly string[]): string {
  let next = body.replace(/\s+$/, "")
  let index = nextPlaceholderIndex(body)
  for (const path of paths) {
    const line = `${attachmentLabel(path, index)}: ${path}`
    next = next.length > 0 ? `${next}\n${line}` : line
    index += 1
  }
  return next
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
