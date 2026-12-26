import { watch } from "node:fs"
import { dirname } from "node:path"
import { fileStamp } from "./file-watch-trigger.ts"

export const WATCH_SETTLE_MS = 10

export function watchSettled(dir: string, look: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let again = false
  let closed = false
  const arm = () => {
    timer = setTimeout(() => {
      timer = undefined
      if (again) arm()
      again = false
      look()
    }, WATCH_SETTLE_MS)
  }
  const watcher = watch(dir, { persistent: false }, () => {
    if (closed) return
    if (timer) again = true
    else arm()
  })
  const close = () => {
    closed = true
    clearTimeout(timer)
    watcher.close()
  }
  watcher.on("error", close)
  return close
}

export function watchTarget(path: string, changed: () => void, recheckMs: number): () => void {
  let was = fileStamp(path)
  const check = () => {
    const now = fileStamp(path)
    if (now === was) return
    was = now
    changed()
  }
  let startup: ReturnType<typeof setTimeout> | undefined
  const catchUp = (delay: number, remaining: number) => {
    if (delay >= remaining) return
    startup = setTimeout(() => {
      catchUp(delay * 2, remaining - delay)
      check()
    }, delay)
  }
  const unwatch = watchSettled(dirname(path), () => {
    clearTimeout(startup)
    check()
  })
  catchUp(WATCH_SETTLE_MS, recheckMs)
  return () => {
    clearTimeout(startup)
    unwatch()
  }
}
