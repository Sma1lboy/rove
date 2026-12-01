export const FIELD = "relative p-0 text-transparent caret-ink placeholder:text-muted"
export const LAYER =
  "pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap text-ink [overflow-wrap:break-word] touch:text-[length:var(--fs-display)]"
const PILL = "rounded-full py-[2px] box-decoration-clone"
export const BADGE = `${PILL} bg-hover text-ink`
export const LOADING = `${PILL} text-muted bg-[linear-gradient(90deg,var(--hover)_0%,var(--hover)_35%,var(--line-active)_50%,var(--hover)_65%,var(--hover)_100%)] bg-size-[300%_100%] motion-safe:animate-shimmer`
export const BROKEN = "text-muted"
const ICON = "absolute top-1/2 left-1/2 size-[1em] max-w-none -translate-x-1/2 -translate-y-1/2"
export const FAVICON = `${ICON} rounded-[3px] bg-[#fff] p-px`
export const GLYPH = `${ICON} text-muted`
