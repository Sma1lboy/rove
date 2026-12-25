import themes from "@/lib/registry-themes.json"
import { type Palette, SHADCN_NEUTRAL } from "@/lib/shadcn-neutral"

export type Mode = "light" | "dark"
type Pair = Record<Mode, Palette>

const ACCENT_KEYS = ["primary", "primary-foreground", "ring"]
const without = (palette: Palette, keys: readonly string[]): Palette =>
  Object.fromEntries(Object.entries(palette).filter(([name]) => !keys.includes(name)))

function tinted(hue: number, chroma: number): Pair {
  const at = (l: number, c = 1) => `oklch(${l} ${(chroma * c).toFixed(4)} ${hue})`
  const text = (fg: string) => ({
    foreground: fg,
    "card-foreground": fg,
    "popover-foreground": fg,
    "secondary-foreground": fg,
    "accent-foreground": fg,
  })
  return {
    light: {
      background: at(0.985, 0.3),
      ...text(at(0.21, 0.8)),
      card: at(0.955, 0.5),
      popover: at(0.975, 0.35),
      secondary: at(0.93, 0.7),
      muted: at(0.93, 0.7),
      "muted-foreground": at(0.47),
      accent: "color-mix(in srgb, var(--foreground) 7%, transparent)",
      destructive: "#ad2f36",
      border: at(0.88, 0.8),
      input: at(0.88, 0.8),
    },
    dark: {
      background: at(0.18, 0.6),
      ...text(at(0.93, 0.5)),
      card: at(0.21, 0.6),
      popover: at(0.17, 0.6),
      secondary: at(0.27, 0.7),
      muted: at(0.27, 0.7),
      "muted-foreground": at(0.72),
      accent: "color-mix(in srgb, var(--foreground) 7%, transparent)",
      destructive: "#ec6f74",
      border: at(0.32, 0.8),
      input: at(0.32, 0.8),
    },
  }
}

export const BASES = {
  paper: {
    label: "Paper",
    light: without(themes.rove.light, ACCENT_KEYS),
    dark: without(themes.rove.dark, ACCENT_KEYS),
  },
  neutral: {
    label: "Neutral",
    light: without(SHADCN_NEUTRAL.light, ACCENT_KEYS),
    dark: without(SHADCN_NEUTRAL.dark, ACCENT_KEYS),
  },
  slate: { label: "Slate", ...tinted(255, 0.022) },
  sage: { label: "Sage", ...tinted(150, 0.018) },
  mauve: { label: "Mauve", ...tinted(325, 0.018) },
  sand: { label: "Sand", ...tinted(85, 0.02) },
} as const satisfies Record<string, { label: string } & Pair>

export const ACCENTS = {
  clay: { label: "Clay", light: "#b5532f", dark: "#cc785c" },
  ink: { label: "Ink", light: "#171717", dark: "#e5e5e5" },
  blue: { label: "Blue", light: "#2a5bd7", dark: "#7ea6f8" },
  green: { label: "Green", light: "#2c6e49", dark: "#7fc8a0" },
  plum: { label: "Plum", light: "#7d3c98", dark: "#c99be0" },
  amber: { label: "Amber", light: "#a35a00", dark: "#f0b24a" },
} as const satisfies Record<string, { label: string } & Record<Mode, string>>

export const RADII = {
  square: { label: "Square", control: "4px", icon: "4px", item: "3px", overlay: "6px", panel: "8px" },
  soft: {
    label: "Soft",
    control: themes.base.light["radius-control"],
    icon: themes.base.light["radius-icon"],
    item: themes.base.light["radius-item"],
    overlay: themes.base.light["radius-overlay"],
    panel: themes.base.light["radius-panel"],
  },
  round: { label: "Round", control: "14px", icon: "999px", item: "10px", overlay: "16px", panel: "20px" },
  pill: { label: "Pill", control: "999px", icon: "999px", item: "10px", overlay: "16px", panel: "20px" },
} as const

export type BaseId = keyof typeof BASES
export type AccentId = keyof typeof ACCENTS
export type RadiusId = keyof typeof RADII
export interface Theme {
  readonly base: BaseId
  readonly accent: AccentId | `#${string}`
  readonly radius: RadiusId
}

export const PRESETS = [
  { id: "rove", label: "Rove", note: "Warm paper and clay", theme: { base: "paper", accent: "clay", radius: "soft" } },
  {
    id: "shadcn",
    label: "shadcn default",
    note: "The neutral theme you start with",
    theme: { base: "neutral", accent: "ink", radius: "soft" },
  },
  {
    id: "graphite",
    label: "Graphite",
    note: "Cool grey, blue, small corners",
    theme: { base: "slate", accent: "blue", radius: "soft" },
  },
  {
    id: "moss",
    label: "Moss",
    note: "Green on a grey green page",
    theme: { base: "sage", accent: "green", radius: "round" },
  },
  {
    id: "plum",
    label: "Plum",
    note: "Purple on a pink grey page",
    theme: { base: "mauve", accent: "plum", radius: "pill" },
  },
  {
    id: "amber",
    label: "Amber",
    note: "Sand, amber and square corners",
    theme: { base: "sand", accent: "amber", radius: "square" },
  },
] as const satisfies readonly { id: string; label: string; note: string; theme: Theme }[]

export const ROVE: Theme = PRESETS[0].theme
export const sameTheme = (a: Theme, b: Theme) => a.base === b.base && a.accent === b.accent && a.radius === b.radius
export const presetOf = (theme: Theme) => PRESETS.find((preset) => sameTheme(preset.theme, theme))

const rgb = (hex: string) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16))
const toHex = (parts: readonly number[]) => `#${parts.map((n) => Math.round(n).toString(16).padStart(2, "0")).join("")}`
const mix = (a: string, b: string, share: number) => toHex(rgb(a).map((n, i) => n + ((rgb(b)[i] ?? n) - n) * share))

function luminance(hex: string) {
  const [r = 0, g = 0, b = 0] = rgb(hex).map((n) => {
    const c = n / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const LIGHT_TEXT = "#fafafa"
const DARK_TEXT = "#141414"
const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
export const textOn = (hex: string) =>
  ratio(luminance(hex), luminance(LIGHT_TEXT)) >= ratio(luminance(hex), luminance(DARK_TEXT)) ? LIGHT_TEXT : DARK_TEXT

export function accentOf(accent: Theme["accent"], mode: Mode): string {
  if (!accent.startsWith("#")) return ACCENTS[accent as AccentId][mode]
  if (mode === "light") return luminance(accent) > 0.35 ? mix(accent, "#000000", 0.35) : accent
  return luminance(accent) < 0.3 ? mix(accent, "#ffffff", 0.45) : accent
}

export function paletteOf(theme: Theme, mode: Mode): Palette {
  const primary = accentOf(theme.accent, mode)
  const radius = Object.entries(RADII[theme.radius]).filter(([name]) => name !== "label")
  const exact = theme.base === "neutral" && theme.accent === "ink" ? SHADCN_NEUTRAL[mode] : undefined
  return {
    ...BASES[theme.base][mode],
    primary,
    "primary-foreground": textOn(primary),
    ring: primary,
    ...exact,
    ...Object.fromEntries(radius.map(([name, value]) => [`radius-${name}`, value])),
  }
}

const block = (selector: string, palette: Palette) =>
  `${selector} {\n${Object.entries(palette)
    .map(([name, value]) => `  --${name}: ${value};`)
    .join("\n")}\n}`

export function cssOf(theme: Theme): string {
  const light = paletteOf(theme, "light")
  const dark = Object.fromEntries(
    Object.entries(paletteOf(theme, "dark")).filter(([name]) => !name.startsWith("radius-")),
  )
  return `${block(":root", light)}\n\n${block(".dark", dark)}`
}
