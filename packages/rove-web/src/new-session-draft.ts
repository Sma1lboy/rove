const PROMPT_KEY = "rove.web.newSession.prompt"
export const ATTACHMENTS_KEY = "rove.web.newSession.attachments"

let draft = sessionStorage.getItem(PROMPT_KEY) ?? ""

export function promptDraft(): string {
  return draft
}

export function keepDraft(text: string): void {
  draft = text
  try {
    sessionStorage.setItem(PROMPT_KEY, text)
  } catch {}
}

export const WORKTREE_KEY = "rove.web.newSession.worktree"
export const newTaskMode = (): "worktree" | "folder" =>
  localStorage.getItem(WORKTREE_KEY) !== "0" ? "worktree" : "folder"
