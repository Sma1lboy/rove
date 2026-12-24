import { statSync } from "node:fs"
import { basename, dirname, join } from "node:path"

const POLL_MS = 200

export interface FileWatchTriggerOptions {
  readonly filePath: string
  readonly matchBasenames?: readonly string[]
  readonly debounceMs: number
  readonly onTrigger: () => void
  readonly onError: (err: unknown) => void
}

export function fileStamp(path: string): string {
  try {
    const s = statSync(path, { bigint: true })
    return `${s.mtimeNs}:${s.size}:${s.ino}`
  } catch {
    return "absent"
  }
}

export function startFileWatchTrigger(opts: FileWatchTriggerOptions): () => void {
  if (opts.debounceMs <= 0) return () => {}

  const dir = dirname(opts.filePath)
  const names = [...new Set([basename(opts.filePath), ...(opts.matchBasenames ?? [])])]

  let timer: ReturnType<typeof setTimeout> | null = null

  const trigger = (): void => {
    try {
      opts.onTrigger()
    } catch (err) {
      opts.onError(err)
    }
  }

  const schedule = (): void => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      trigger()
    }, opts.debounceMs)
    timer.unref?.()
  }

  const stampOf = (name: string): string => fileStamp(join(dir, name))

  const stamps = new Map<string, string>()
  for (const name of names) stamps.set(name, stampOf(name))

  const poll = setInterval(() => {
    for (const name of names) {
      const stamp = stampOf(name)
      if (stamp === stamps.get(name)) continue
      stamps.set(name, stamp)
      schedule()
    }
  }, POLL_MS)
  poll.unref?.()

  return () => {
    clearInterval(poll)
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
  }
}
