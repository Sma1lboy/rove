type Lab = readonly [number, number, number]

const toLinear = (c: number) => {
  const s = c / 255
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}
const toSrgb = (l: number) => (l <= 0.0031308 ? l * 12.92 : 1.055 * Math.max(l, 0) ** (1 / 2.4) - 0.055)

export function toOklab(red: number, green: number, blue: number): Lab {
  const [r, g, b] = [toLinear(red), toLinear(green), toLinear(blue)]
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

function linearOf([L, A, B]: Lab): [number, number, number] {
  const l3 = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3
  const m3 = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3
  const s3 = (L - 0.0894841775 * A - 1.291485548 * B) ** 3
  return [
    4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
    -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
    -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3,
  ]
}

export function fromOklab(lab: Lab): string {
  return `#${linearOf(lab)
    .map((c) =>
      Math.round(Math.min(1, Math.max(0, toSrgb(c))) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`
}

export const oklabOf = (hex: string): Lab =>
  toOklab(
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  )

const GAMUT_SLACK = 0.002
const displayable = (lab: Lab) => linearOf(lab).every((c) => c >= -GAMUT_SLACK && c <= 1 + GAMUT_SLACK)

function hexKeepingHue(L: number, A: number, B: number): string {
  let k = 1
  while (k > 0.05 && !displayable([L, A * k, B * k])) k *= 0.92
  return fromOklab([L, A * k, B * k])
}

const CUBE_LEVELS = [0, 95, 135, 175, 215, 255] as const
const TEXT_GAP = 0.33
const KEEP_FROM = 0.5
const KEEP_FULL = 0.7
const FULL_CHROMA = 0.06

const ramp = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

export function extendedAnsi(background: string, foreground: string): string[] | null {
  const paper = oklabOf(background)
  const ink = oklabOf(foreground)
  if (![...paper, ...ink].every(Number.isFinite)) return null
  const light = paper[0] > ink[0]
  const themed = (t: number) => paper[0] + (ink[0] - paper[0]) * t
  const out: string[] = []
  for (let n = 0; n < 216; n++) {
    const [L, A, B] = toOklab(
      CUBE_LEVELS[Math.floor(n / 36)] ?? 0,
      CUBE_LEVELS[Math.floor(n / 6) % 6] ?? 0,
      CUBE_LEVELS[n % 6] ?? 0,
    )
    const keep = light ? ramp(KEEP_FROM, KEEP_FULL, L) * Math.min(1, Math.hypot(A, B) / FULL_CHROMA) : 0
    const mapped = themed(L)
    const tint = (axis: 1 | 2) => paper[axis] + (ink[axis] - paper[axis]) * L
    out.push(hexKeepingHue(mapped + (Math.min(L, paper[0] - TEXT_GAP) - mapped) * keep, A + tint(1), B + tint(2)))
  }
  for (let k = 0; k < 24; k++) {
    const t = (k + 1) / 25
    out.push(fromOklab([themed(t), paper[1] + (ink[1] - paper[1]) * t, paper[2] + (ink[2] - paper[2]) * t]))
  }
  return out
}

export function withExtendedAnsi<T extends { readonly background?: string; readonly foreground?: string }>(
  theme: T,
): T & { readonly extendedAnsi?: string[] } {
  const colors = theme.background && theme.foreground ? extendedAnsi(theme.background, theme.foreground) : null
  return colors ? { ...theme, extendedAnsi: colors } : theme
}
