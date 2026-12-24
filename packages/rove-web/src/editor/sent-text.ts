import { sha256 } from "@noble/hashes/sha2.js"
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js"

export interface SentMark {
  readonly chars: number
  readonly sha256: string
}

export type Sent = string | SentMark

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

export function isSent(text: string | undefined, sent: Sent | null | undefined): boolean {
  if (text === undefined || sent === null || sent === undefined) return false
  if (typeof sent === "string") return text === sent
  return text.length === sent.chars && markOf(text)?.sha256 === sent.sha256
}
