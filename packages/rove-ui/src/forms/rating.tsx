import { RatingItem, Rating as Root } from "@ui-sdk/react/rating"
import { cn } from "../cn"
import { Icon } from "../icon"

const STAR =
  "relative grid flex-none cursor-pointer place-items-center text-border-strong/40 transition-[scale,color] duration-150 ease-snap has-focus-visible:rounded-control has-focus-visible:outline-1 has-focus-visible:outline-offset-1 has-focus-visible:outline-ring motion-safe:data-highlighted:scale-112 motion-safe:active:scale-90 data-readonly:cursor-default data-readonly:data-highlighted:scale-none data-readonly:active:scale-none data-disabled:cursor-default motion-reduce:transition-none"
const LIT =
  "pointer-events-none absolute inset-0 grid place-items-center text-primary *:[clip-path:inset(0_calc(100%_-_var(--rating-fill,0)_*_100%)_0_0)]"
const SIZE = { sm: "size-5 touch:size-9", md: "size-7 touch:size-10" } as const

export function Rating(props: {
  label: string
  value: number | null
  onChange?: (next: number | null) => void
  max?: number
  half?: boolean
  clearable?: boolean
  readOnly?: boolean
  disabled?: boolean
  size?: keyof typeof SIZE
  showValue?: boolean
  name?: string
}) {
  const size = props.size ?? "md"
  const max = props.max ?? 5
  return (
    <span className="inline-flex max-w-full items-center gap-2 font-sans">
      <Root
        aria-label={props.label}
        value={props.value}
        onValueChange={(next) => props.onChange?.(next)}
        max={max}
        step={props.half ? 0.5 : 1}
        deselectable={props.clearable}
        readOnly={props.readOnly ?? !props.onChange}
        disabled={props.disabled}
        name={props.name}
        className="inline-flex items-center data-disabled:opacity-50"
      >
        <RatingItem className={cn(STAR, SIZE[size])}>
          <Icon name="star-filled" size={size === "sm" ? "md" : "lg"} />
          <span className={LIT} aria-hidden="true">
            <Icon name="star-filled" size={size === "sm" ? "md" : "lg"} />
          </span>
        </RatingItem>
      </Root>
      {props.showValue && (
        <span className="text-meta text-muted-foreground tabular-nums">
          {props.value === null ? "–" : props.value.toFixed(props.half || !Number.isInteger(props.value) ? 1 : 0)}
          <span className="text-subtle-foreground"> / {max}</span>
        </span>
      )}
    </span>
  )
}
