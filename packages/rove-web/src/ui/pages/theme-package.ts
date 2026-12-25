import type {
  ThemeDensity,
  ThemeFrame,
  ThemeSlotSurface,
  ThemeSlotVariant,
} from "@sma1lboy/rove-core/theme/package/index.ts"

export const TP_ERROR_BANNER =
  "flex flex-wrap items-center gap-2 border-b-hairline border-destructive bg-card px-3 py-1.5 font-sans text-meta text-foreground"
export const TP_ERROR_BADGE = "rounded-control bg-destructive px-2 py-0.5 font-semibold text-background"
export const TP_ERROR_MSG = "min-w-0 flex-1 truncate text-destructive"
export const TP_ERROR_ACTIONS = "ml-auto flex flex-none items-center gap-2"

export const TP_ERROR_BOX =
  "flex flex-col gap-2 rounded-item bg-[color-mix(in_oklab,var(--destructive)_10%,var(--panel))] p-3 font-sans text-meta text-foreground"
export const TP_ERROR_TITLE = "font-semibold text-[color-mix(in_oklab,var(--destructive)_85%,var(--foreground))]"
export const TP_ERROR_STACK =
  "m-0 max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-xs bg-background p-2 font-mono text-meta text-muted-foreground"

export const TP_DECL_ROW_BASE =
  "flex w-full min-w-0 flex-col gap-0.5 rounded-item px-2.5 py-1.5 text-left transition-colors"
export const TP_DECL_PRIMARY = "flex min-w-0 items-center gap-1.5 text-title text-foreground"
export const TP_DECL_SECONDARY =
  "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 font-sans text-meta text-muted-foreground"
export const TP_DECL_PILL =
  "inline-flex items-center gap-1 rounded-control bg-secondary px-2 py-0.5 font-sans text-meta text-muted-foreground"

export const TP_CARD_PANE = "rounded-md border-hairline border-border bg-card overflow-hidden"

export function tpShellClass(frame: ThemeFrame | undefined): string {
  return frame === "cards" ? "bg-background p-[var(--tp-shell-pad,8px)] gap-[var(--tp-pane-gap,8px)]" : ""
}

export function tpPaneCardClass(frame: ThemeFrame | undefined): string {
  return frame === "cards" ? TP_CARD_PANE : ""
}

export function tpDensityRowClass(density: ThemeDensity | undefined): string {
  if (density === "compact") return "min-h-6 py-0.5 px-2"
  if (density === "spacious") return "min-h-11 py-2 px-3"
  return "min-h-8 py-1.25 px-2.5"
}

export function tpSlotSurfaceClass(surface: ThemeSlotSurface | undefined, selected: boolean): string {
  if (surface === "surface")
    return selected
      ? "bg-selected border-hairline border-primary"
      : "bg-card border-hairline border-border hover:bg-accent"
  if (surface === "inset")
    return selected ? "bg-selected border-hairline border-primary" : "bg-secondary hover:bg-accent"
  if (surface === "accentSoft")
    return selected ? "bg-primary-soft border-hairline border-primary" : "bg-primary-soft/60 hover:bg-primary-soft"
  if (surface === "paper") return selected ? "bg-selected" : "bg-background hover:bg-accent"
  if (surface === "sidebar") return selected ? "bg-selected" : "bg-sidebar hover:bg-accent"
  if (surface === "engineTint") {
    return selected
      ? "border-hairline border-primary bg-[color-mix(in_srgb,var(--tp-engine-color,var(--accent))_22%,var(--surface))]"
      : "border-hairline border-border bg-[color-mix(in_srgb,var(--tp-engine-color,var(--surface))_11%,var(--surface))] hover:bg-[color-mix(in_srgb,var(--tp-engine-color,var(--surface))_17%,var(--surface))]"
  }
  return selected ? "bg-selected" : "hover:bg-accent"
}

export function tpSlotVariantClass(variant: ThemeSlotVariant | undefined): string {
  if (variant === "card") return "rounded-md mb-1"
  if (variant === "pill") return "rounded-full px-3"
  if (variant === "compact") return "rounded-xs py-0.5"
  if (variant === "minimal") return "rounded-none px-1.5"
  return "rounded-item"
}

export const TP_STATUS_BAR =
  "col-span-full flex min-w-0 items-center gap-3 border-t-hairline border-border bg-card px-3 py-1 font-sans text-meta whitespace-nowrap text-muted-foreground"

export const TP_PANEL_HEADER =
  "flex min-w-0 items-center justify-between gap-2 border-b-hairline border-border bg-card px-2.5 py-1.5 font-sans text-meta text-foreground"
export const TP_PANEL_SUMMARY =
  "flex flex-wrap items-center gap-2 border-b-hairline border-border bg-secondary px-2.5 py-1.5 font-sans text-meta text-muted-foreground"
