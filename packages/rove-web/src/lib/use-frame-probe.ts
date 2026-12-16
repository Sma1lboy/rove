
import { useEffect, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import type { FrameProbe } from "../browser/browser-url.ts"

const FRESH_MS = 60_000

export interface ProbeAnswer {
  readonly probe: FrameProbe | null
  readonly at: number
}

export class ProbeAnswers {
  private readonly known = new Map<string, ProbeAnswer>()

  get(url: string): ProbeAnswer | undefined {
    return this.known.get(url)
  }

  due(url: string, now: number): boolean {
    const answer = this.known.get(url)
    return !answer || now - answer.at >= FRESH_MS
  }

  set(url: string, probe: FrameProbe | null, now: number): void {
    if (probe === null && this.known.get(url)?.probe) return
    this.known.set(url, { probe, at: now })
  }
}

const answers = new ProbeAnswers()

export function useFrameProbe(
  client: BridgeClient,
  url: string,
  enabled: boolean,
): { pending: boolean; probe: FrameProbe | null } {
  const [, answered] = useState(0)
  useEffect(() => {
    if (!enabled || !answers.due(url, Date.now())) return
    let live = true
    client
      .request<FrameProbe>("browser.probe", { url, origin: window.location.origin })
      .then(
        (probe) => answers.set(url, probe, Date.now()),
        () => answers.set(url, null, Date.now()),
      )
      .then(() => live && answered((n) => n + 1))
    return () => {
      live = false
    }
  }, [client, url, enabled])
  const known = enabled ? answers.get(url) : undefined
  return { pending: enabled && !known, probe: known?.probe ?? null }
}
