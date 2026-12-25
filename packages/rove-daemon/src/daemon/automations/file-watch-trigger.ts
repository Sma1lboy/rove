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

const lookers = new Set<() => void>()
const seen = new Map<string, string>()
let beat: { readonly timer: ReturnType<typeof setInterval>; readonly clock: typeof setInterval } | null = null

function stampOnce(path: string): string {
  let stamp = seen.get(path)
  if (stamp === undefined) {
    stamp = fileStamp(path)
    seen.set(path, stamp)
  }
  return stamp
}

function onBeat(look: () => void): () => void {
  lookers.add(look)
  if (beat && beat.clock !== setInterval) {
    clearInterval(beat.timer)
    beat = null
  }
  if (!beat) {
    const timer = setInterval(() => {
      seen.clear()
      for (const each of [...lookers]) each()
    }, POLL_MS)
    timer.unref?.()
    beat = { timer, clock: setInterval }
  }
  return () => {
    lookers.delete(look)
    if (lookers.size > 0 || !beat) return
    clearInterval(beat.timer)
    beat = null
  }
}

export function startFileWatchTrigger(opts: FileWatchTriggerOptions): () => void {
  if (opts.debounceMs <= 0) return () => {}

  const dir = dirname(opts.filePath)
  const paths = [...new Set([basename(opts.filePath), ...(opts.matchBasenames ?? [])])].map((name) => join(dir, name))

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

  const stamps = new Map<string, string>()
  for (const path of paths) stamps.set(path, fileStamp(path))

  const leave = onBeat(() => {
    for (const path of paths) {
      const stamp = stampOnce(path)
      if (stamp === stamps.get(path)) continue
      stamps.set(path, stamp)
      schedule()
    }
  })

  return () => {
    leave()
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
  }
}
