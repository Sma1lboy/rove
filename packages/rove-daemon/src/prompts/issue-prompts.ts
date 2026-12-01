import type { Issue } from "../daemon/issues-store.ts"

function promptHeader(issue: Issue): string[] {
  const lines = [`Work on user story #${issue.id}: ${issue.title}`, ""]
  const body = issue.body.trim()
  if (body) lines.push(body, "")
  return lines
}

export function issueWorktreePrompt(issue: Issue, api: string, product: string): string {
  return [
    ...promptHeader(issue),
    `Treat this as the story's dedicated ${product} task session: work only in this task worktree, and preserve any repo init instructions already delivered to the session.`,
    "Before finishing, verify the acceptance criteria implied by the story and summarize what changed plus any verification still needed.",
    "Then merge the task branch back into the current project's main branch after the worktree is clean and checks pass.",
    `When the work lands, run: ${api} issue-update --repo . --id ${issue.id} --status done`,
  ].join("\n")
}

export function issueProjectPrompt(issue: Issue, api: string): string {
  return [
    ...promptHeader(issue),
    "You are working directly in the project checkout — no dedicated worktree or branch was created. Keep changes reviewable and do not switch branches unless asked.",
    "Before finishing, verify the acceptance criteria implied by the story and summarize what changed plus any verification still needed.",
    `When the work lands, run: ${api} issue-update --repo . --id ${issue.id} --status done`,
  ].join("\n")
}

export function issueMergePrompt(issue: Issue, api: string): string {
  return [
    `Finish user story #${issue.id}: ${issue.title}`,
    "",
    "Verify the acceptance criteria implied by the story, then summarize what changed and any verification still needed.",
    "Then merge this task branch back into the current project's main branch after the worktree is clean and checks pass. Resolve conflicts if needed.",
    `When the work lands, run: ${api} issue-update --repo . --id ${issue.id} --status done`,
  ].join("\n")
}
