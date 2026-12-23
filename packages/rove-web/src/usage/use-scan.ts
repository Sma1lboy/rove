import { useEffect, useState } from "react"
import { type Remembered, UNKNOWN_OP, useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { useReload } from "../mods/pages-kit.ts"

const SCAN_POLL_MS = 3_000
const IDLE_POLL_MS = 60_000

export function useScan<T>(
  model: AppModel,
  op: string,
  scanning: (reply: T) => boolean,
  { off = false, stopIfUnknown = false }: { readonly off?: boolean; readonly stopIfUnknown?: boolean } = {},
): Remembered<T> {
  const [fast, setFast] = useState(true)
  const [stopped, setStopped] = useState(false)
  const [tick] = useReload(stopped ? null : fast ? SCAN_POLL_MS : IDLE_POLL_MS)
  const read = useRemembered<T>(model, op, off ? null : {}, { cue: tick, freshMs: fast ? 0 : 15_000 })
  const unknown = stopIfUnknown && read.code === UNKNOWN_OP
  const wantFast = unknown ? fast : !read.failed && (read.value === undefined || scanning(read.value))
  useEffect(() => {
    if (wantFast !== fast) setFast(wantFast)
    if (unknown !== stopped) setStopped(unknown)
  }, [wantFast, fast, unknown, stopped])
  return read
}
