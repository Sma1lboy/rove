import { setNarrowBreakpoint } from "@sma1lboy/rove-core/lib/pure/display/narrow-mode.ts"
/** @jsxImportSource @opentui/react */
import { NARROW_BELOW_KEY } from "@sma1lboy/rove-core/state/prefs/narrow-layout.ts"
import { useOptionalKV } from "../context/kv"

export function NarrowLayoutSync() {
  const kv = useOptionalKV()
  if (kv) setNarrowBreakpoint(kv.get(NARROW_BELOW_KEY))
  return null
}
