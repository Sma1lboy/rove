"use client"
import { useLook } from "@/lib/look"
import { useLang } from "@/lib/use-lang"

const LABEL = "font-mono text-meta text-muted-foreground"

export function Surfaces() {
  const { style } = useLook()
  const { t } = useLang()
  return (
    <div
      style={style}
      role="img"
      aria-label={t.surfaces}
      className="not-prose my-6 rounded-[calc(var(--radius-panel)+12px)] border-hairline border-border/60 bg-canvas p-3 text-foreground"
    >
      <p className={`px-3 pt-1 pb-3 ${LABEL}`}>bg-canvas</p>
      <div className="grid gap-6 rounded-panel bg-panel p-5 sm:grid-cols-2">
        <div className="flex flex-col gap-4">
          <p className={LABEL}>bg-panel, rounded-panel</p>
          <div className="flex w-fit gap-0.5 rounded-[calc(var(--radius-control)_+_4px)] bg-control p-1 text-meta">
            <span className="rounded-control bg-raised px-3 py-1 font-medium shadow-knob">bg-raised</span>
            <span className="px-3 py-1 text-muted-foreground">bg-control, rounded-control</span>
          </div>
        </div>
        <div className="flex flex-col rounded-overlay border-hairline border-border/60 bg-popover p-edge-1 shadow-popover">
          <p className={`px-3 pt-2 pb-2 ${LABEL}`}>bg-popover, rounded-overlay</p>
          <span className="rounded-item bg-selected px-3 py-1 font-mono text-meta">bg-selected, rounded-item</span>
          <span className="rounded-item px-3 py-1 font-mono text-meta">rounded-item</span>
        </div>
      </div>
    </div>
  )
}
