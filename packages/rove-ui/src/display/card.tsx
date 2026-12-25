import type { ComponentProps, ReactNode } from "react"
import { cn } from "../cn"

const PAD = {
  sm: "[--card-pad:0.75rem] [--card-inset:0.375rem]",
  md: "[--card-pad:1rem] [--card-inset:0.5rem]",
  lg: "[--card-pad:1.25rem] [--card-inset:0.5rem]",
} as const
const PRESS =
  "cursor-pointer text-left transition-[background-color,scale] duration-120 ease-out hover:bg-[color-mix(in_oklab,var(--accent)_45%,var(--panel))] active:scale-99 focus-visible:outline-1 focus-visible:outline-ring motion-reduce:transition-none motion-reduce:active:scale-none"
const BLEED = "mx-[calc(var(--card-inset)_-_var(--card-pad))]"
const BLEED_ENDS =
  "first:mt-[calc(var(--card-inset)_-_var(--card-pad))] last:mb-[calc(var(--card-inset)_-_var(--card-pad))]"

export const CARD_INNER_RADIUS = "rounded-[max(var(--radius-item),calc(var(--radius-panel)_-_var(--card-inset)))]"

export type CardPad = keyof typeof PAD
export type CardRow = boolean | "start" | "stretch"
const ROW = { start: "items-start", stretch: "items-stretch" } as const

export const cardClass = ({
  pad = "md",
  press = false,
  row = false,
}: { pad?: CardPad; press?: boolean; row?: CardRow } = {}): string =>
  `relative flex min-w-0 ${row ? `flex-row flex-wrap ${row === true ? "items-center" : ROW[row]}` : "flex-col"} gap-3 rounded-panel bg-panel p-(--card-pad) font-sans text-body text-foreground outline-hairline outline-border/60 ${PAD[pad]} ${press ? PRESS : ""}`

export function Card({
  pad,
  row,
  className,
  children,
  ...rest
}: { pad?: CardPad; row?: CardRow } & ComponentProps<"div">) {
  return (
    <div className={cn(cardClass({ pad, row }), className)} {...rest}>
      {children}
    </div>
  )
}

export function CardTitle({
  title,
  note,
  children,
}: {
  title: ReactNode
  note?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="flex min-w-0 items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <h3 className="m-0 text-title font-semibold text-balance wrap-anywhere text-foreground">{title}</h3>
        {note && <p className="m-0 text-meta leading-body text-pretty text-muted-foreground">{note}</p>}
      </div>
      {children && <div className="-my-0.5 flex max-w-[50%] min-w-0 flex-none items-center gap-1">{children}</div>}
    </div>
  )
}

export function CardInset({
  plain,
  className,
  children,
}: {
  plain?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <div
      className={cn("min-w-0 overflow-hidden", CARD_INNER_RADIUS, BLEED, BLEED_ENDS, !plain && "bg-canvas", className)}
    >
      {children}
    </div>
  )
}

export function CardFooter({
  line,
  className,
  children,
}: {
  line?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <div
      className={cn(
        "mt-auto flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 text-meta text-muted-foreground",
        line
          ? "border-t-hairline border-t-border/60 pt-3"
          : `min-h-11 bg-canvas px-[calc(var(--card-pad)_-_var(--card-inset))] py-2 ${CARD_INNER_RADIUS} ${BLEED} ${BLEED_ENDS}`,
        className,
      )}
    >
      {children}
    </div>
  )
}
