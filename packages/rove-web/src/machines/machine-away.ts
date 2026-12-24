import { useEffect, useRef } from "react"
import { everyVisible } from "../lib/every-visible.ts"

const RETRY_MS = 5_000
const PASSES: ReadonlySet<unknown> = new Set(["MACHINE_UNREACHABLE", "MACHINE_NO_ANSWER"])

export const isMachineAway = (err: unknown): boolean =>
  typeof err === "object" && err !== null && "code" in err && PASSES.has(err.code)

export function retryOnce(retry: () => void): () => void {
  const stop = everyVisible(RETRY_MS, () => {
    stop()
    retry()
  })
  return stop
}

export function useMachineRetry(failure: object | false | null, retry: () => void): void {
  const latest = useRef(retry)
  latest.current = retry
  useEffect(() => (failure ? retryOnce(() => latest.current()) : undefined), [failure])
}
