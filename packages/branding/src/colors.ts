
const dark = {
  bg: "#141413",
  bgSoft: "#1A1917",
  panel: "#2B2A27",
  border: "#3A3835",
  fg: "#EAE7DF",
  muted: "#A9A39A",
  blue: "#CC785C",
  cyan: "#D4967E",
  green: "#9ACA86",
  magenta: "#9B87F5",
  yellow: "#E8C96B",
  orange: "#D97757",
  red: "#EC6F74",
} as const

const light: typeof dark = {
  bg: "#F6F3EC",
  bgSoft: "#FDFCF9",
  panel: "#EFEAE0",
  border: "#DFD8CB",
  fg: "#3B322A",
  muted: "#7C7266",
  blue: "#C46B48",
  cyan: "#A85E3E",
  green: "#5F8C49",
  magenta: "#7C68CE",
  yellow: "#B08A2F",
  orange: "#C9714F",
  red: "#B65742",
}

export const palettes = { dark, light } as const

export const isDark = process.env.ROVE_BRAND_THEME === "dark"

export const colors = isDark ? dark : light

export const monoStack =
  '"JetBrains Mono", "IBM Plex Mono", "SF Mono", "Menlo", "Consolas", ui-monospace, monospace'
