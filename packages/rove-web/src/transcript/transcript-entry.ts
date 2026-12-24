import { type MouseEvent, useMemo } from "react"
import { t } from "../i18n/index.ts"
import { appendAndFocus } from "../terminal/composer/term-drafts.ts"
import { menu, toast } from "../ui.ts"
import { writeClipboard } from "../ui/controls/copy-button.tsx"
import { replyQuote } from "./chat-picker.ts"
import { type Entry, entryCopyText } from "./transcript-data.ts"

export type EntryActs = {
  text: (entry: Entry) => string
  copy: (entry: Entry) => void
  quote?: (entry: Entry) => void
  remember?: (entry: Entry) => void
  rewind?: (entry: Entry) => void
  fork?: (entry: Entry, message: string) => Promise<void>
  menu?: (e: MouseEvent, entry: Entry, forkAt?: string) => void
}

export function useEntryActs(o: {
  draft: string | null
  remembers: boolean
  failed: ReadonlySet<string>
  declined: ReadonlySet<string>
  rewind?: (entry: Entry) => void
  fork?: (entry: Entry, message: string) => Promise<void>
}): EntryActs {
  const { draft, remembers, failed, declined, rewind, fork } = o
  return useMemo(() => {
    const text = (entry: Entry) => entryCopyText(entry, failed, declined)
    const said = (entry: Entry) => text(entry).trim()
    const copy = (entry: Entry) =>
      void writeClipboard(text(entry)).then((ok) =>
        ok ? toast(t("transcript.copied")) : toast(t("menu.copyFailed"), "error"),
      )
    if (!draft) return { text, copy }
    const draftIn = (text: string | null) => text && appendAndFocus(draft, text)
    const quote = (entry: Entry) => draftIn(replyQuote(said(entry)))
    const remember = (entry: Entry) => draftIn(t("transcript.rememberDraft", { text: said(entry) }))
    const openMenu = (e: MouseEvent, entry: Entry, forkAt?: string) => {
      if (!said(entry) || window.getSelection()?.toString()) return
      e.preventDefault()
      const items = [
        { label: t("transcript.copy"), run: () => copy(entry) },
        { label: t("chatbar.quote"), run: () => quote(entry) },
        { label: t("transcript.remember"), run: () => remember(entry) },
        ...(rewind && entry.ref ? [{ label: t("rewind.act"), run: () => rewind(entry) }] : []),
        ...(fork && forkAt ? [{ label: t("rewind.fork"), run: () => void fork(entry, forkAt) }] : []),
      ]
      menu.set({ x: e.clientX, y: e.clientY, target: e.currentTarget as HTMLElement, items })
    }
    const acts = { text, copy, quote, rewind, fork }
    return remembers ? { ...acts, remember, menu: openMenu } : acts
  }, [draft, remembers, failed, declined, rewind, fork])
}

type ToolState = {
  entry: Entry
  failed: ReadonlySet<string>
  declined: ReadonlySet<string>
  outputs: ReadonlyMap<string, string>
  toolImages: ReadonlyMap<string, readonly string[]>
  ended: ReadonlyMap<string, string>
  live: boolean
}
const PER_TOOL = new Set(["failed", "declined", "outputs", "toolImages", "ended", "live"])

const sameTools = (a: Entry, b: Entry) =>
  a.tools.length === b.tools.length && a.tools.every((tool, i) => tool === b.tools[i])
const sameEntry = (a: Entry, b: Entry) => {
  const [was, now] = [a as unknown as Record<string, unknown>, b as unknown as Record<string, unknown>]
  if (Object.keys(was).length !== Object.keys(now).length) return false
  for (const key in now) if (key !== "tools" && was[key] !== now[key]) return false
  return sameTools(a, b)
}

export function entryUnchanged<P extends ToolState>(a: P, b: P): boolean {
  for (const key in b) if (key !== "entry" && !PER_TOOL.has(key) && a[key] !== b[key]) return false
  if (a.entry !== b.entry && !sameEntry(a.entry, b.entry)) return false
  return b.entry.tools.every(
    ({ callId: id }) =>
      a.failed.has(id) === b.failed.has(id) &&
      a.declined.has(id) === b.declined.has(id) &&
      a.outputs.get(id) === b.outputs.get(id) &&
      a.toolImages.get(id) === b.toolImages.get(id) &&
      a.ended.get(id) === b.ended.get(id) &&
      (a.live === b.live || b.outputs.has(id) || b.ended.has(id)),
  )
}
