const KEPT = "rove.web.drafts"
const drafts = new Map<string, string>()
const listeners = new Set<() => void>()

export function restoreDrafts(): void {
  drafts.clear()
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(KEPT) ?? "{}")
    if (!raw || typeof raw !== "object") return
    for (const [key, text] of Object.entries(raw)) if (typeof text === "string" && text !== "") drafts.set(key, text)
  } catch {}
}
restoreDrafts()

export const draftKey = (taskId: string, tabId: string): string => `${taskId}/${tabId}`

export const getDraft = (key: string): string => drafts.get(key) ?? ""

export function setDraft(key: string, text: string): void {
  if (text === "") drafts.delete(key)
  else drafts.set(key, text)
  try {
    sessionStorage.setItem(KEPT, JSON.stringify(Object.fromEntries(drafts)))
  } catch {}
  for (const listener of listeners) listener()
}

export const leftAfterSend = (now: string, sent: string): string => (now.startsWith(sent) ? now.slice(sent.length) : "")

export function subscribeDrafts(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function appendQuote(key: string, quote: string): void {
  const typed = getDraft(key).trimEnd()
  setDraft(key, typed === "" ? quote : `${typed}\n\n${quote}`)
}
