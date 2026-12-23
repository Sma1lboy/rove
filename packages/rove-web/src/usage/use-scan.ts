import { useEffect, useState } from "react"
import { type Remembered, useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { useReload } from "../mods/pages-kit.ts"

const SCAN_POLL_MS = 3_000
const IDLE_POLL_MS = 60_000

interface Scanned {
  readonly scanning: { readonly done: number; readonly total: number } | null
  readonly error: string | null
}

export function useScan<T extends Scanned>(
  model: AppModel,
  op: string,
  ready: (reply: T) => boolean,
  off = false,
): Remembered<T> {
  const [fast, setFast] = useState(true)
  const [tick] = useReload(fast ? SCAN_POLL_MS : IDLE_POLL_MS)
  const read = useRemembered<T>(model, op, off ? null : {}, { cue: tick, freshMs: fast ? 0 : 15_000 })
  const now = read.value
  const wantFast = !read.failed && (!now || !ready(now) || now.scanning !== null) && now?.error == null
  useEffect(() => {
    if (wantFast !== fast) setFast(wantFast)
  }, [wantFast, fast])
  return read
}
