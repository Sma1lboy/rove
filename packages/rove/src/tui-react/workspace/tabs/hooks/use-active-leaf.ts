import { leaves } from "@sma1lboy/rove-core/tabs/split-core.ts"
import type { PersistedSplit } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { useEffect, useState } from "react"

export interface PaneFocus {
  readonly tabId: string
  readonly leaf: string
}

export function useActiveLeaf(split: PersistedSplit, target: PaneFocus | null): [string, (leaf: string) => void] {
  const [active, setActive] = useState(split.activeLeafId)
  useEffect(() => setActive(split.activeLeafId), [split])
  // biome-ignore lint/correctness/useExhaustiveDependencies: a request is applied once; later layout changes keep the pane in use.
  useEffect(() => {
    if (target && leaves(split.root).some((leaf) => leaf.id === target.leaf)) setActive(target.leaf)
  }, [target])
  return [active, setActive]
}
