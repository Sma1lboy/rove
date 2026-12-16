const OMP_SPINNER_FRAMES: readonly string[] = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"]

const BRAND = "π"

export const OMP_WORKING_PREFIXES: readonly string[] = OMP_SPINNER_FRAMES.map((frame) => `${BRAND} ${frame}`)

export const OMP_ATTENTION_PREFIXES: readonly string[] = [`${BRAND} !`]

export const OMP_STATUS_PREFIXES: readonly string[] = [
  ...OMP_WORKING_PREFIXES,
  ...OMP_ATTENTION_PREFIXES,
  `${BRAND} >`,
  `${BRAND}:`,
]

export const PI_STATUS_PREFIXES: readonly string[] = [`${BRAND} -`]
