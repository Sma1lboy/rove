import { useState } from "react"
import { useFormDraft } from "../terminal/composer/form-draft.ts"
import { NEW_SESSION_DRAFT, appendQuote, getDraft, setDraft } from "../terminal/composer/term-drafts.ts"
import { type NewSessionStart, actionDraftKey } from "../ui.ts"

export const ATTACHMENTS_KEY = "rove.web.newSession.attachments"

export const promptDraft = (): string => getDraft(NEW_SESSION_DRAFT)

export const keepDraft = (text: string): void => setDraft(NEW_SESSION_DRAFT, text)

export const WORKTREE_KEY = "rove.web.newSession.worktree"

const given = new WeakSet<NewSessionStart>()

export function usePromptDraft(seed: NewSessionStart) {
  const retry = useFormDraft(actionDraftKey(seed), { prompt: seed.prompt ?? "" })
  const [prompt, setPromptState] = useState(() => {
    if (seed.prompt && !seed.retryOf && !given.has(seed)) {
      given.add(seed)
      if (!promptDraft().includes(seed.prompt)) appendQuote(NEW_SESSION_DRAFT, seed.prompt)
    }
    return promptDraft()
  })
  if (seed.retryOf) return [retry.now.prompt, (text: string) => retry.patch({ prompt: text })] as const
  const setPrompt = (text: string): void => {
    keepDraft(text)
    setPromptState(text)
  }
  return [prompt, setPrompt] as const
}
