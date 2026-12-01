const drafts = new Map<string, string>()
const listeners = new Set<() => void>()

export const draftKey = (taskId: string, tabId: string): string => `${taskId}/${tabId}`

export const getDraft = (key: string): string => drafts.get(key) ?? ""

export function setDraft(key: string, text: string): void {
  if (text === "") drafts.delete(key)
  else drafts.set(key, text)
  for (const listener of listeners) listener()
}

export function subscribeDrafts(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function appendQuote(key: string, quote: string): void {
  const typed = getDraft(key).trimEnd()
  setDraft(key, typed === "" ? quote : `${typed}\n\n${quote}`)
}
