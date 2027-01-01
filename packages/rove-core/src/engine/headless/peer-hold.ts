import { followUps } from "./follow-ups.ts"

export const PEER_HOLD_MS = 10 * 60_000

export interface PeerHold {
  readonly take: (id: string, text: string) => void
  readonly settled: () => void
  readonly stop: () => void
}

export function peerHold(opts: {
  readonly asking: () => boolean
  readonly watched: () => Promise<boolean>
  readonly deliver: (text: string, id: string) => void
  readonly path: string | null
}): PeerHold {
  let letIn = false
  let stopped = false
  let limit: ReturnType<typeof setTimeout> | undefined
  const held = followUps(
    () => opts.asking() && !letIn,
    ({ id, text }) => opts.deliver(text, id),
    () => {},
    opts.path,
  )
  const flush = (): void => {
    for (const _ of held.waiting()) held.drain()
    if (held.waiting().length > 0) return
    clearTimeout(limit)
    limit = undefined
  }
  const release = (): void => {
    letIn = true
    flush()
    letIn = false
  }
  const settled = (): void => void setTimeout(flush, 0)
  return {
    take(id, text): void {
      held.add(id, text)
      if (held.waiting().length === 0) return
      limit ??= setTimeout(release, PEER_HOLD_MS)
      void opts.watched().then((yes) => {
        if (!yes && !stopped) release()
      })
    },
    settled,
    stop(): void {
      stopped = true
      held.stop()
      clearTimeout(limit)
    },
  }
}
