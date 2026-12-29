import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control"
import { cn } from "./cn"
import { useHeld } from "./forms/held"
import { PRESS } from "./motion"

export const TRACK =
  "group/seg relative rounded-[min(var(--radius-control)_+_4px,var(--radius-overlay))] border-hairline border-border bg-control p-edge-1 touch:rounded-[min(var(--radius-control)_+_4px,var(--radius-panel)_+_6px)] w-narrow:rounded-[min(var(--radius-control)_+_4px,var(--radius-panel)_+_6px)]"
export const THUMB =
  "pointer-events-none absolute rounded-control transition-[left,top,width,height] duration-180 ease-snap not-data-visible:hidden data-[activation-direction=none]:transition-none motion-reduce:transition-none after:absolute after:inset-0 after:rounded-[inherit] after:bg-inherit after:transition-transform after:duration-150 after:ease-out motion-safe:group-has-[:is([data-checked],[data-selected])~[data-press]]/seg:after:translate-x-1.5 motion-safe:group-has-[[data-press]~:is([data-checked],[data-selected])]/seg:after:-translate-x-1.5 motion-reduce:after:transition-none"
export const RAISED = "bg-raised shadow-knob"
export const PICK =
  "relative max-w-full cursor-pointer truncate rounded-control text-center font-sans font-medium transition-[color,background-color,scale] duration-120 ease-out motion-reduce:transition-none active:scale-97 motion-reduce:active:scale-none focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring"

const AT =
  "top-(--segmented-control-indicator-top) left-(--segmented-control-indicator-left) h-(--segmented-control-indicator-height) w-(--segmented-control-indicator-width)"

export function Segmented<T extends string | number>({
  label,
  value,
  picks,
  onPick,
}: {
  label: string
  value: T
  picks: readonly { readonly value: T; readonly label: string }[]
  onPick: (next: T) => unknown
}) {
  const [shown, pick] = useHeld(value, onPick)
  return (
    <SegmentedControl
      aria-label={label}
      value={picks.some((p) => p.value === shown) ? String(shown) : null}
      onValueChange={(next) => {
        const found = picks.find((p) => String(p.value) === next)
        if (found && found.value !== shown) pick(found.value)
      }}
      className={cn(
        TRACK,
        "m-0 inline-flex min-h-8 max-w-full min-w-0 flex-wrap gap-0.5 touch:gap-2 [&:has(>[data-visible])>[data-checked]]:bg-transparent",
      )}
    >
      <SegmentedControlIndicator className={cn(THUMB, RAISED, AT)} />
      {picks.map((pick) => (
        <SegmentedControlItem
          key={pick.value}
          value={String(pick.value)}
          {...PRESS}
          data-tip={pick.label}
          data-tip-cut=""
          className={cn(
            PICK,
            picks.length > 9 ? "px-2" : "px-3",
            "min-h-6 flex-auto py-1 text-meta tabular-nums w-narrow:min-h-10 touch:min-h-11 w-narrow:touch:min-h-11 touch:min-w-11",
            "data-checked:bg-raised data-checked:text-foreground data-unchecked:text-subtle-foreground data-unchecked:hover:text-foreground",
          )}
        >
          {pick.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  )
}
