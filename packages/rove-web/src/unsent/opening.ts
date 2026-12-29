import { dropSend, onceKey, recordSend } from "./log.ts"

export const NEW_SESSION_OP = "newSession"

function hold(op: string, args: Readonly<Record<string, unknown>>): () => void {
  const once = onceKey()
  recordSend({ once, at: Date.now(), op, args })
  return () => dropSend(once)
}

export const holdWords = (repo: string | undefined, prompt: string): (() => void) =>
  prompt ? hold(NEW_SESSION_OP, { repo, prompt }) : () => {}

export const holdOpening = (taskId: string, prompt: string): (() => void) =>
  prompt ? hold("tab.send", { taskId, tabId: "tab-1", prompt }) : () => {}
