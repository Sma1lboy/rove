import { createHash } from "node:crypto"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"

export interface AppendParseCacheOptions<S, C> {
  initial: (ctx: C) => S
  parseChunk: (chunk: string, prev: S, ctx: C) => S
  maxFiles?: number
}

interface CacheEntry<S, C> {
  context: C
  prefixLength: number
  prefixHash: string
  state: S
}

const EDGE_CHARS = 4096
const DEFAULT_MAX_FILES = 64

function edgeFingerprint(raw: string, length: number): string {
  const hash = createHash("sha256")
  if (length <= EDGE_CHARS * 3) return hash.update(raw.slice(0, length)).digest("hex")
  const midStart = Math.floor((length - EDGE_CHARS) / 2)
  return hash
    .update(`${length}:`)
    .update(raw.slice(0, EDGE_CHARS))
    .update(raw.slice(midStart, midStart + EDGE_CHARS))
    .update(raw.slice(length - EDGE_CHARS, length))
    .digest("hex")
}

export function createAppendParseCache<S, C = void>(
  opts: AppendParseCacheOptions<S, C>,
): (filePath: string, raw: string, ctx: C) => S {
  const maxFiles = opts.maxFiles ?? DEFAULT_MAX_FILES
  const cache = new Map<string, CacheEntry<S, C>>()

  function remember(filePath: string, entry: CacheEntry<S, C>): void {
    cache.delete(filePath)
    cache.set(filePath, entry)
    if (cache.size > maxFiles) {
      const oldest = cache.keys().next().value
      if (oldest !== undefined) cache.delete(oldest)
    }
  }

  return function parseCached(filePath: string, raw: string, ctx: C): S {
    const stableLength = raw.lastIndexOf("\n") + 1
    const entry = cache.get(filePath)
    const canVerify = entry !== undefined && Object.is(entry.context, ctx) && entry.prefixLength <= stableLength
    const verifiedHash = canVerify ? edgeFingerprint(raw, entry.prefixLength) : null
    const unchanged = canVerify && verifiedHash === entry.prefixHash
    let prefixState: S
    if (unchanged) {
      prefixState =
        entry.prefixLength < stableLength
          ? opts.parseChunk(raw.slice(entry.prefixLength, stableLength), entry.state, ctx)
          : entry.state
    } else {
      prefixState = opts.parseChunk(raw.slice(0, stableLength), opts.initial(ctx), ctx)
    }

    if (!unchanged || entry.prefixLength !== stableLength || entry.state !== prefixState) {
      const prefixHash =
        unchanged && entry.prefixLength === stableLength && verifiedHash !== null
          ? verifiedHash
          : edgeFingerprint(raw, stableLength)
      remember(filePath, {
        context: ctx,
        prefixLength: stableLength,
        prefixHash,
        state: prefixState,
      })
    }

    const tail = raw.slice(stableLength)
    return tail.trim().length > 0 ? opts.parseChunk(tail, prefixState, ctx) : prefixState
  }
}

const sortedMessages = new WeakMap<readonly Message[], readonly Message[]>()

export function sortByTimestamp(messages: readonly Message[]): readonly Message[] {
  const hit = sortedMessages.get(messages)
  if (hit) return hit
  const sorted = [...messages].sort((a, b) => (a.timestamp < b.timestamp ? -1 : a.timestamp > b.timestamp ? 1 : 0))
  sortedMessages.set(messages, sorted)
  return sorted
}
