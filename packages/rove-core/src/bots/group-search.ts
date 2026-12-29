import { withoutReactions } from "../cards/react.ts"
import { readMessage, scanTurns } from "./group-store.ts"
import {
  type GroupAround,
  type GroupFound,
  type GroupHit,
  type GroupTurn,
  foldText as fold,
  searchTerms,
} from "./group.ts"

export const SEARCH_HITS = 20
export const SEARCH_MS = 120
export const SEARCH_QUERY = 80
const LEAD = 36
const SNIPPET = 150

const flat = (text: string) => text.replace(/\s+/g, " ").trim()

function occurrences(text: string, term: string): number {
  let n = 0
  for (let at = text.indexOf(term); at >= 0; at = text.indexOf(term, at + term.length)) n++
  return n
}

function match(text: string, terms: readonly string[]): { text: string; count: number } | null {
  const shown = flat(text)
  const low = fold(shown)
  if (!terms.every((term) => low.includes(term))) return null
  const at = Math.min(...terms.map((term) => low.indexOf(term)))
  const from = Math.max(0, at - LEAD)
  const cut = shown.slice(from, from + SNIPPET)
  const text_ = `${from > 0 ? "…" : ""}${cut}${from + SNIPPET < shown.length ? "…" : ""}`
  return { text: text_, count: terms.length === 1 ? occurrences(low, terms[0] as string) : 1 }
}

function turnHits(turn: GroupTurn, terms: readonly string[]): GroupHit[] {
  const base = { seq: turn.seq, ...(turn.thread && { thread: turn.thread }) }
  const said = turn.replies.flatMap((row, i) => {
    const found = row.state === "done" && row.text ? match(withoutReactions(row.text), terms) : null
    return found
      ? [
          {
            ref: `${turn.seq}.${row.id ?? i + 1}`,
            ...base,
            ...(row.at && { at: row.at }),
            member: row.member,
            ...found,
          },
        ]
      : []
  })
  const asked = match(turn.author ? withoutReactions(turn.text) : turn.text, terms)
  return [
    ...said.reverse(),
    ...(asked
      ? [
          {
            ref: `${turn.seq}`,
            ...base,
            ...(turn.at && { at: turn.at }),
            ...(turn.author && { member: turn.author }),
            ...asked,
          },
        ]
      : []),
  ]
}

export function searchGroup(
  id: string,
  query: string,
  before = Number.MAX_SAFE_INTEGER,
  budget = SEARCH_MS,
): GroupFound {
  const terms = searchTerms(query)
  const hits: GroupHit[] = []
  const started = Date.now()
  let reached = 0
  let reachedAt: number | undefined
  let next: number | undefined
  let unread = 0
  if (!terms.length) return { hits, reached }
  scanTurns(id, before - 1, -1, (turn, seq) => {
    if (turn) hits.push(...turnHits(turn, terms))
    else unread++
    reached = seq
    reachedAt = turn?.at ?? reachedAt
    const more = seq > 1 && (hits.length >= SEARCH_HITS || Date.now() - started > budget)
    if (more) next = seq
    return !more
  })
  return { hits, reached, ...(reachedAt && { reachedAt }), ...(next && { next }), ...(unread && { unread }) }
}

export const AROUND = 6
const PAGE = 12

function walk(id: string, from: number, step: 1 | -1, limit: number): { turns: GroupTurn[]; more: boolean } {
  const turns: GroupTurn[] = []
  let more = false
  scanTurns(id, from, step, (turn) => {
    if (!turn || turn.thread) return true
    if (turns.length === limit) more = true
    else turns.push(turn)
    return !more
  })
  return { turns: step < 0 ? turns.reverse() : turns, more }
}

export function turnsAround(
  id: string,
  at: { ref: string } | { before: number } | { after: number },
): GroupAround | null {
  if ("before" in at) {
    const { turns, more } = walk(id, at.before - 1, -1, PAGE)
    return { turns, older: more, newer: true }
  }
  if ("after" in at) {
    const { turns, more } = walk(id, at.after + 1, 1, PAGE)
    return { turns, older: true, newer: more }
  }
  const found = readMessage(id, at.ref)
  if (!found) return null
  if (found.thread) return { thread: found.thread, turns: [], older: false, newer: false }
  const seq = Number(at.ref.split(".")[0])
  const here = walk(id, seq, -1, AROUND + 1)
  const after = walk(id, seq + 1, 1, AROUND)
  return { turns: [...here.turns, ...after.turns], older: here.more, newer: after.more }
}
