const BLUR =
  "border-hairline backdrop-blur-md backdrop-saturate-150 [@media(prefers-reduced-transparency:reduce)]:backdrop-filter-none"
const ELEVATION = "[box-shadow:inset_0_1px_0_color-mix(in_srgb,white_14%,transparent),var(--shadow-popover)]"
const FILL =
  "bg-[color-mix(in_srgb,var(--secondary)_60%,transparent)] [@media(prefers-reduced-transparency:reduce)]:bg-secondary [@supports_not_((backdrop-filter:blur(1px))_or_(-webkit-backdrop-filter:blur(1px)))]:bg-secondary"
const TONE = {
  neutral: `border-[color-mix(in_srgb,var(--foreground)_12%,transparent)] ${FILL}`,
  faint: `border-[color-mix(in_srgb,var(--foreground)_5%,transparent)] ${FILL}`,
  on: `border-primary ${FILL}`,
} as const

export const glassSurface = (tone: keyof typeof TONE): string => `${BLUR} ${TONE[tone]}`
export const glass = (tone: keyof typeof TONE = "neutral"): string => `${glassSurface(tone)} ${ELEVATION}`

export const SQUARE = "rounded-control"
export const SQUARE_BAR = "rounded-control"

export const PRESS =
  "transition-transform duration-120 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-none"

export const GLASS_HOVER = "enabled:hover:bg-linear-to-b enabled:hover:from-accent enabled:hover:to-accent"
export const GLASS_HOVER_IN =
  "group-enabled/glass:group-hover/glass:bg-linear-to-b group-enabled/glass:group-hover/glass:from-accent group-enabled/glass:group-hover/glass:to-accent"
