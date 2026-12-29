import { reactsOnly, withoutReactions } from "../cards/react.ts"
import type { GroupFile, GroupMember, GroupQuote, GroupTurn } from "./group.ts"

export const onlyReacts = (text: string, files?: readonly GroupFile[]): boolean => !files?.length && reactsOnly(text)

export interface PublicMessage {
  readonly ref: string
  readonly seq: number
  readonly at?: number
  readonly author?: GroupMember
  readonly text: string
  readonly quote?: GroupQuote
  readonly files?: readonly GroupFile[]
  readonly thread?: string
}

export function publicMessages(turn: GroupTurn): PublicMessage[] {
  const out: PublicMessage[] = []
  if (!turn.status && !(turn.author && onlyReacts(turn.text, turn.files)))
    out.push({
      ref: `${turn.seq}`,
      seq: turn.seq,
      ...(turn.at && { at: turn.at }),
      ...(turn.author && { author: turn.author }),
      text: turn.author ? withoutReactions(turn.text) : turn.text,
      ...(turn.quote && { quote: turn.quote }),
      ...(turn.files?.length ? { files: turn.files } : {}),
      ...(turn.thread && { thread: turn.thread }),
    })
  turn.replies.forEach((r, i) => {
    if (r.state === "done" && r.text && !reactsOnly(r.text))
      out.push({
        ref: `${turn.seq}.${r.id ?? i + 1}`,
        seq: turn.seq,
        ...(r.at && { at: r.at }),
        author: r.member,
        text: withoutReactions(r.text),
        ...(turn.thread && { thread: turn.thread }),
      })
  })
  return out
}

export const speaker = (m: PublicMessage) => (m.author ? `${m.author.name} (bot)` : "the owner (human)")
