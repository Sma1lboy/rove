import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react"
import { t } from "../i18n/index.ts"
import { dragLayout } from "../ui.ts"
import { blockDividerClass } from "../ui/shell/blocks.ts"
import type { DividerBox } from "./block-layout.ts"
import { setWeights } from "./block-model.ts"
import { blockBusy, editBlocks, flushBlocks } from "./block-state.ts"

const STEP_PX = 16
const BIG_STEP_PX = 64
const REACH_PX = 3

export function Divider({ taskId, box }: { taskId: string; box: DividerBox }) {
  const row = box.dir === "row"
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
  const grab = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    const el = e.currentTarget
    try {
      el.setPointerCapture(e.pointerId)
    } catch {}
    const from = row ? e.clientX : e.clientY
    blockBusy.set("resize")
    dragLayout(true)
    const move = (ev: PointerEvent) => put(a + (row ? ev.clientX : ev.clientY) - from, false)
    const done = () => {
      el.removeEventListener("pointermove", move)
      el.removeEventListener("pointerup", done)
      el.removeEventListener("pointercancel", done)
      blockBusy.set(null)
      dragLayout(false)
      flushBlocks()
    }
    el.addEventListener("pointermove", move)
    el.addEventListener("pointerup", done)
    el.addEventListener("pointercancel", done)
  }
  const nudge = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const by = e.key === (row ? "ArrowLeft" : "ArrowUp") ? -1 : e.key === (row ? "ArrowRight" : "ArrowDown") ? 1 : 0
    if (by === 0) return
    e.preventDefault()
    put(a + by * (e.shiftKey ? BIG_STEP_PX : STEP_PX), true)
  }
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={row ? "vertical" : "horizontal"}
      aria-label={t("panel.blockResize")}
      title={t("panel.blockResize")}
      data-block-divider={box.dir}
      className={blockDividerClass(row)}
      style={
        row
          ? { left: box.x - REACH_PX, top: box.y, width: box.w + REACH_PX * 2, height: box.h }
          : { left: box.x, top: box.y - REACH_PX, width: box.w, height: box.h + REACH_PX * 2 }
      }
      onPointerDown={grab}
      onKeyDown={nudge}
      onDoubleClick={() => put((a + b) / 2, true)}
    />
  )
}
