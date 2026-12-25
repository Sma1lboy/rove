import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control"
import { cn } from "./cn"
import { PRESS } from "./motion"

const THUMB =
  "pointer-events-none absolute top-(--segmented-control-indicator-top) left-(--segmented-control-indicator-left) h-(--segmented-control-indicator-height) w-(--segmented-control-indicator-width) rounded-control bg-raised shadow-knob transition-[left,top,width,height] duration-180 ease-snap not-data-visible:hidden data-[activation-direction=none]:transition-none motion-reduce:transition-none after:absolute after:inset-0 after:rounded-[inherit] after:bg-inherit after:transition-transform after:duration-150 after:ease-out motion-safe:group-has-[[data-checked]~[data-press]]/seg:after:translate-x-1.5 motion-safe:group-has-[[data-press]~[data-checked]]/seg:after:-translate-x-1.5 motion-reduce:after:transition-none"

export function Segmented<T extends string | number>({
  label,
  value,
  picks,
  onPick,
}: {
  label: string
  value: T
  picks: readonly { readonly value: T; readonly label: string }[]
  onPick: (next: T) => void
}) {
  return (
    <SegmentedControl
      aria-label={label}
      value={picks.some((pick) => pick.value === value) ? String(value) : null}
      onValueChange={(next) => {
        const pick = picks.find((p) => String(p.value) === next)
        if (pick && pick.value !== value) onPick(pick.value)
      }}
      className="group/seg relative m-0 inline-flex min-h-8 min-w-0 flex-wrap gap-0.5 touch:gap-2 rounded-[1.25rem] bg-secondary p-0.75 [&:has(>[data-visible])>[data-checked]]:bg-transparent"
    >
      <SegmentedControlIndicator className={THUMB} />
      {picks.map((pick) => (
        <SegmentedControlItem
          key={pick.value}
          value={String(pick.value)}
          {...PRESS}
          className={cn(
            "relative flex-auto rounded-control px-3 py-1 text-center font-sans text-meta font-medium whitespace-nowrap transition-colors duration-120 min-h-6.5 w-narrow:min-h-10 touch:min-h-11 w-narrow:touch:min-h-11 touch:min-w-11",
            "active:scale-97 motion-reduce:active:scale-none",
            "focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring",
            "data-checked:bg-raised data-checked:text-foreground data-unchecked:text-muted-foreground data-unchecked:hover:text-foreground",
          )}
        >
          {pick.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  )
}
