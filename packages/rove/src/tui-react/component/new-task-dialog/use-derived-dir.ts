import { filterSubdirs, listSubdirs, splitPathForDirSuggest } from "@sma1lboy/rove-core/lib/node/path-helpers.ts"
import { useMemo } from "react"

export function useDerivedDir(value: string) {
  const split = useMemo(() => splitPathForDirSuggest(value), [value])
  const filtered = useMemo(() => filterSubdirs(listSubdirs(split.base), split.filter), [split])
  return { split, filtered }
}
