export type RowSize = "row" | "rail" | "file" | "file-narrow" | "pane"

const SIZE: Readonly<Record<RowSize, string>> = {
  row: "min-h-6.5 touch:min-h-10 narrow:min-h-13",
  rail: "min-h-(--rail-row) touch:min-h-10 narrow:min-h-13",
  file: "min-h-6 font-mono text-meta touch:min-h-10 narrow:min-h-11",
  "file-narrow": "min-h-9 font-mono text-meta touch:min-h-11",
  pane: "min-h-[calc(var(--rail-row)-4px)] touch:min-h-10 narrow:min-h-11",
}

export const LIFTED = "bg-accent cursor-grabbing scale-[1.02] motion-reduce:scale-none"
export function rowClass(o: {
  readonly selected?: boolean
  readonly moving?: boolean
  readonly lifted?: boolean
  readonly grab?: boolean
  readonly size?: RowSize
  readonly stack?: boolean
  readonly pane?: boolean
}): string {
  const layout = o.stack
    ? "flex-col items-stretch gap-0.5 px-2 py-2"
    : `items-center gap-2 py-1 ${o.pane ? "pr-1.75 pl-1.5" : "pr-1.5 pl-2"}`
  const bg = o.lifted
    ? LIFTED
    : o.moving
      ? "bg-primary-soft"
      : o.selected
        ? "bg-selected"
        : "hover:bg-accent data-menu-open:bg-accent"
  const press = o.lifted ? "" : "active:scale-97 motion-reduce:active:scale-none"
  const grab = o.grab && !o.lifted ? "cursor-grab" : ""
  return `relative flex w-full rounded-item text-left ${press} ${grab} ${layout} ${SIZE[o.size ?? "row"]} ${bg}`
}

export const ROW_TITLE = "row-title min-w-0 flex-1 truncate"
export const ROW_TITLE_RAIL = "row-title min-w-0 flex-auto truncate text-(length:--fs-title)"

export const ROW_TITLE_RUNNING =
  "running-shimmer:bg-[linear-gradient(90deg,var(--ink)_0%,var(--ink)_35%,var(--accent)_50%,var(--ink)_65%,var(--ink)_100%)] running-shimmer:bg-size-[300%_100%] running-shimmer:bg-clip-text running-shimmer:text-transparent running-shimmer:animate-shimmer"

export const GLYPH = "flex w-[1ch] flex-none items-center justify-center font-mono"

export const CHIPS =
  "flex flex-none gap-1 font-sans tabular-nums text-meta [&>[data-dots]]:translate-y-[0.5px] [&>[data-cloud]]:translate-y-px"
