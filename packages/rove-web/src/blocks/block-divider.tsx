import { ResizeGrip, gapGrip } from "@sma1lboy/rove-ui/resize-grip.tsx"
import { useEffect, useRef } from "react"
import { t } from "../i18n/index.ts"
import { dragLayout } from "../ui.ts"
import type { DividerBox } from "./block-layout.ts"
import { setWeights } from "./block-model.ts"
import { blockBusy, editBlocks, flushBlocks } from "./block-state.ts"

export function Divider({ taskId, box }: { taskId: string; box: DividerBox }) {
  const edge = box.dir === "row" ? "column" : "row"
  const a = box.sizes[box.index] as number
  const b = box.sizes[box.index + 1] as number
  const lo = box.mins[box.index] as number
  const hi = a + b - (box.mins[box.index + 1] as number)
  const put = (first: number, persist: boolean) => {
    const sizes = [...box.sizes]
    sizes[box.index] = Math.max(lo, Math.min(hi, first))
    sizes[box.index + 1] = a + b - (sizes[box.index] as number)
    editBlocks(taskId, (blocks) => setWeights(blocks, box.path, sizes), persist)
  }
  const held = useRef(false)
  const hold = (on: boolean) => {
    held.current = on
    blockBusy.set(on ? "resize" : null)
    dragLayout(on)
    if (!on) flushBlocks()
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a divider that leaves in the middle of a drag lets go here
  useEffect(() => () => void (held.current && hold(false)), [])
  return (
    <ResizeGrip
      edge={edge}
      title={t("panel.blockResize")}
      data-block-divider={box.dir}
      style={gapGrip(edge, box)}
      onResizeStart={() => hold(true)}
      onResize={(moved) => put(a + moved, false)}
      onResizeEnd={(how) => {
        if (how === "cancel" && held.current) put(a, false)
        if (held.current) hold(false)
      }}
      onNudge={(moved) => put(a + moved, true)}
      onDoubleClick={() => put((a + b) / 2, true)}
    />
  )
}
