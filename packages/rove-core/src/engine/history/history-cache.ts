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

export function createAppendParseCache<S, C = void>(
  opts: AppendParseCacheOptions<S, C>,
): (filePath: string, raw: string, ctx: C) => S {
  const maxFiles = opts.maxFiles ?? 8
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
    const verifiedLength = Math.min(entry?.prefixLength ?? 0, stableLength)
    const hash = createHash("sha256").update(raw.slice(0, verifiedLength))

    const unchanged =
      entry !== undefined &&
      Object.is(entry.context, ctx) &&
      entry.prefixLength <= stableLength &&
      hash.copy().digest("hex") === entry.prefixHash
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
      remember(filePath, {
        context: ctx,
        prefixLength: stableLength,
        prefixHash: hash.update(raw.slice(verifiedLength, stableLength)).digest("hex"),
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
