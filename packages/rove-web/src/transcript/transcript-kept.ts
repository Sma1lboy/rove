import type { RawMessage, ReadReply } from "./transcript-data.ts"

const KEPT_CHARS = 256 * 1024

type Page = ReadReply["history"]
interface Part {
  readonly messages: readonly RawMessage[]
  readonly older: string | null
  readonly size: number
}
export interface KeptPages {
  readonly parts: readonly Part[]
  readonly full?: boolean
}

const indexed = (page: Page): RawMessage[] =>
  (page?.messages ?? []).map((m, i) => (m.index === undefined ? { ...m, index: (page?.firstIndex ?? 0) + i } : m))
const sizeOf = (messages: readonly RawMessage[]) => JSON.stringify(messages).length
const total = (parts: readonly Part[]) => parts.reduce((sum, part) => sum + part.size, 0)

export function keptFrom(reply: Pick<ReadReply, "history" | "olderCursor">): KeptPages {
  const messages = indexed(reply.history)
  return { parts: [{ messages, older: reply.olderCursor ?? null, size: sizeOf(messages) }] }
}

function replaced(part: Part, again: ReadonlyMap<number | undefined, RawMessage>): Part {
  if (!part.messages.some((m) => again.has(m.index))) return part
  const messages = part.messages.map((m) => again.get(m.index) ?? m)
  return { ...part, messages, size: sizeOf(messages) }
}

export function keptNewer(was: KeptPages, page: Page, older?: string | null): KeptPages {
  const all = indexed(page)
  const newest = was.parts.at(-1)?.messages.at(-1)?.index ?? -1
  const fresh = all.filter((m) => (m.index ?? 0) > newest)
  const again = new Map(all.map((m) => [m.index, m]))
  const kept = { ...was, parts: was.parts.map((part) => replaced(part, again)) }
  const last = kept.parts.at(-1)
  if (!fresh.length || !last) return kept
  const cut = fresh.length === all.length && !!older && last.messages.length > 0
  const parts = cut
    ? [...kept.parts, { messages: fresh, older, size: sizeOf(fresh) }]
    : [...kept.parts.slice(0, -1), { ...last, messages: [...last.messages, ...fresh], size: last.size + sizeOf(fresh) }]
  let drop = 0
  for (let size = total(parts); drop < parts.length - 1 && size > KEPT_CHARS; drop++) size -= parts[drop]?.size ?? 0
  return drop ? { parts: parts.slice(drop), full: true } : { ...kept, parts }
}

export function keptOlder(kept: KeptPages, page: Page, older?: string | null): KeptPages {
  if (kept.full) return kept
  const oldest = kept.parts[0]?.messages[0]?.index ?? Number.POSITIVE_INFINITY
  const messages = indexed(page).filter((m) => (m.index ?? 0) < oldest)
  const size = sizeOf(messages)
  if (total(kept.parts) + size > KEPT_CHARS) return { ...kept, full: true }
  return { parts: [{ messages, older: older ?? null, size }, ...kept.parts] }
}

export function keptReply(kept: KeptPages, cursor: string | null, startedOver?: boolean): ReadReply {
  const messages = kept.parts.flatMap((part) => part.messages)
  return {
    source: "history",
    history: { messages, firstIndex: messages[0]?.index ?? 0 },
    cursor,
    olderCursor: kept.parts[0]?.older ?? null,
    ...(startedOver ? { startedOver: true } : {}),
  }
}
