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

export function watchTarget(path: string, changed: () => void): () => void {
  let was = fileStamp(path)
  return watchSettled(dirname(path), () => {
    const now = fileStamp(path)
    if (now === was) return
    was = now
    changed()
  })
}
