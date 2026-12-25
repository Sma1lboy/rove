import { Toggle as Control, ToggleGroup as Group } from "@ui-sdk/react/toggle"
import type { ReactNode } from "react"
import { cn } from "../cn"
import { Icon, type IconName } from "../icon"
import { PRESS } from "../motion"
import { EASE_COLORS } from "../recipes"
import { PICK, TRACK } from "../segmented"

const FOCUS = "focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring"
const TOGGLE = `inline-flex min-w-0 cursor-pointer items-center justify-center gap-1 border-hairline border-transparent bg-control font-sans text-meta font-medium whitespace-nowrap text-foreground ${EASE_COLORS} ${FOCUS} hover:bg-selected active:scale-97 data-pressed:border-[color-mix(in_oklab,var(--primary)_35%,transparent)] data-pressed:bg-[color-mix(in_oklab,var(--primary)_14%,var(--panel))] data-pressed:text-[color-mix(in_oklab,var(--primary)_85%,var(--foreground))] data-pressed:hover:bg-[color-mix(in_oklab,var(--primary)_20%,var(--panel))] data-disabled:cursor-default data-disabled:opacity-50 data-disabled:hover:bg-control data-disabled:active:scale-none motion-reduce:active:scale-none touch:min-h-10`
const SIZE = {
  sm: "min-h-6 px-2 py-0.5",
  md: "min-h-7 px-3 py-1",
  lg: "min-h-8 px-4 py-1",
} as const
const SQUARE = { sm: "size-6 touch:size-10", md: "size-7 touch:size-10", lg: "size-8 touch:size-11" } as const

export function Toggle(props: {
  pressed: boolean
  onChange: (next: boolean) => void
  label: string
  icon?: IconName
  iconOnly?: boolean
  size?: keyof typeof SIZE
  disabled?: boolean
  children?: ReactNode
}) {
  const size = props.size ?? "md"
  return (
    <Control
      pressed={props.pressed}
      onPressedChange={(next) => props.onChange(next)}
      disabled={props.disabled}
      aria-label={props.iconOnly ? props.label : undefined}
      title={props.iconOnly ? props.label : undefined}
      className={cn(TOGGLE, props.iconOnly ? `${SQUARE[size]} rounded-full p-0` : `${SIZE[size]} rounded-control`)}
    >
      {props.icon && <Icon name={props.icon} size={size === "sm" ? "xs" : "sm"} />}
      {!props.iconOnly && (props.children ?? props.label)}
    </Control>
  )
}

export interface TogglePick<T extends string> {
  readonly value: T
  readonly label: string
  readonly icon?: IconName
  readonly disabled?: boolean
}

export function ToggleGroup<T extends string>(props: {
  label: string
  value: readonly T[]
  picks: readonly TogglePick<T>[]
  onChange: (next: T[]) => void
  single?: boolean
  iconOnly?: boolean
  disabled?: boolean
}) {
  return (
    <Group<T>
      aria-label={props.label}
      value={[...props.value]}
      onValueChange={(next) => props.onChange(next)}
      multiple={!props.single}
      deselectable
      disabled={props.disabled}
      className={cn(
        TRACK,
        "m-0 inline-flex min-h-8 max-w-full min-w-0 flex-wrap self-start gap-0.5 data-disabled:opacity-50 touch:gap-1",
      )}
    >
      {props.picks.map((pick) => (
        <Control
          key={pick.value}
          value={pick.value}
          disabled={pick.disabled}
          aria-label={props.iconOnly ? pick.label : undefined}
          title={props.iconOnly ? pick.label : undefined}
          {...PRESS}
          className={cn(
            PICK,
            "inline-flex min-h-6.5 items-center justify-center gap-1 text-meta text-subtle-foreground hover:text-foreground touch:min-h-10 touch:min-w-10",
            props.iconOnly ? "min-w-6.5 px-2" : "px-3 py-1",
            "data-pressed:bg-raised data-pressed:text-foreground data-pressed:shadow-knob",
            "aria-disabled:cursor-default aria-disabled:opacity-50 aria-disabled:hover:text-subtle-foreground aria-disabled:active:scale-none",
          )}
        >
          {pick.icon && <Icon name={pick.icon} size="sm" />}
          {!props.iconOnly && pick.label}
        </Control>
      ))}
    </Group>
  )
}
