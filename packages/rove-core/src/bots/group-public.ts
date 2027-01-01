import { reactsOnly, withoutReactions } from "../cards/react.ts"
import type { GroupFile, GroupMember, GroupPage, GroupQuote, GroupTurn } from "./group.ts"

export const onlyReacts = (text: string, files?: readonly GroupFile[]): boolean => !files?.length && reactsOnly(text)

const withPages = (text: string, pages: readonly GroupPage[] = []): string =>
  [text, ...pages.map((page) => `[opens for the owner: ${page.url ?? page.path ?? page.view}]`)].join("\n")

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
      text: turn.author ? withPages(withoutReactions(turn.text), turn.pages) : turn.text,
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
        text: withPages(withoutReactions(r.text), r.pages),
        ...(turn.thread && { thread: turn.thread }),
      })
  })
  return out
}

export const speaker = (m: PublicMessage) => (m.author ? `${m.author.name} (bot)` : "the owner (human)")
