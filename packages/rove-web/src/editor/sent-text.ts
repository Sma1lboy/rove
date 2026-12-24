import { sha256 } from "@noble/hashes/sha2.js"
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js"

export interface SentMark {
  readonly chars: number
  readonly sha256: string
}

export type Sent = string | SentMark

const MARK_FROM = 1024 * 1024
const MARK_TO = 2.7 * 1024 * 1024

let last: { readonly text: string; readonly mark: SentMark } | null = null

function markOf(text: string): SentMark | undefined {
  if (last?.text === text) return last.mark
  try {
    last = { text, mark: { chars: text.length, sha256: bytesToHex(sha256(utf8ToBytes(text))) } }
    return last.mark
  } catch {
    return undefined
  }
}

export const sentMark = (sent: Sent): SentMark | undefined => (typeof sent === "string" ? markOf(sent) : sent)

export function markAhead(text: string): void {
  if (text.length > MARK_FROM && text.length <= MARK_TO) markOf(text)
}

export const knownMark = (sent: Sent | undefined): Sent | undefined =>
  typeof sent === "string" && last?.text === sent ? last.mark : sent

export function isSent(text: string | undefined, sent: Sent | null | undefined): boolean {
  if (text === undefined || sent === null || sent === undefined) return false
  if (typeof sent === "string") return text === sent
  return text.length === sent.chars && markOf(text)?.sha256 === sent.sha256
}
