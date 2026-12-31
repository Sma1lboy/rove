import { useLayoutEffect, useRef } from "react"
import { fileByHand } from "./cut-short.ts"

const failed = new Map<string, Set<() => void>>()
const keyOf = (taskId: string, path: string): string => `${taskId}\0${path}`

export function openedAgain(taskId: string, path: string): void {
  fileByHand(path)
  for (const retry of [...(failed.get(keyOf(taskId, path)) ?? [])]) retry()
}

export function useOpenedAgain(taskId: string, path: string, retry: (() => void) | false | null | undefined): void {
  const latest = useRef(retry)
  latest.current = retry
  const waits = Boolean(retry)
  useLayoutEffect(() => {
    if (!waits) return
    const key = keyOf(taskId, path)
    const run = () => {
      if (latest.current) latest.current()
    }
    const all = failed.get(key) ?? new Set()
    failed.set(key, all.add(run))
    return () => {
      all.delete(run)
      if (all.size === 0) failed.delete(key)
    }
  }, [taskId, path, waits])
}
