import { dropSend, onceKey, recordSend } from "./log.ts"

export const NEW_SESSION_OP = "newSession"

export function holdWords(id: string, repo: string | undefined, prompt: string): () => void {
  const once = onceKey()
  recordSend({ once, at: Date.now(), op: NEW_SESSION_OP, args: { id, repo, prompt } })
  return () => dropSend(once)
}
