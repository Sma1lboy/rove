import type { Colors } from "./mermaid-render.ts"

const NAMES = ["paper", "surface", "inset", "line", "ink", "muted", "subtle"] as const
const HUES = ["accent", "info", "success", "warning", "error"] as const
const SERIES = 12
type Rgb = readonly [number, number, number]

const hex = (rgb: Rgb): string => `#${rgb.map((n) => Math.round(n).toString(16).padStart(2, "0")).join("")}`
const mix = (a: Rgb, b: Rgb, part: number): string =>
  hex([0, 1, 2].map((i) => (a[i] ?? 0) * part + (b[i] ?? 0) * (1 - part)) as unknown as Rgb)

export function diagramColors(read: (name: string) => Rgb, dark: boolean): Colors {
  const c = Object.fromEntries(NAMES.map((name) => [name, hex(read(name))])) as Record<(typeof NAMES)[number], string>
  const paper = read("paper")
  const tint = (i: number): string => mix(read(HUES[i % HUES.length] ?? "accent"), paper, i < HUES.length ? 0.4 : 0.25)
  const series = Array.from({ length: SERIES }, (_, i) => [
    [`cScale${i}`, tint(i)],
    [`pie${i + 1}`, tint(i)],
  ]).flat()
  return {
    darkMode: dark,
    background: c.paper,
    primaryColor: c.surface,
    primaryTextColor: c.ink,
    primaryBorderColor: c.subtle,
    secondaryColor: c.inset,
    tertiaryColor: c.paper,
    lineColor: c.muted,
    textColor: c.ink,
    titleColor: c.ink,
    noteBkgColor: c.inset,
    noteTextColor: c.ink,
    noteBorderColor: c.line,
    pieTitleTextColor: c.ink,
    pieLegendTextColor: c.ink,
    pieStrokeColor: c.paper,
    pieOuterStrokeColor: c.line,
    critBkgColor: tint(4),
    critBorderColor: hex(read("error")),
    git0: tint(0),
    ...Object.fromEntries(series),
  }
}

let pen: CanvasRenderingContext2D | null = null

function readNow(): Colors {
  const style = getComputedStyle(document.documentElement)
  pen ??= Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", {
    willReadFrequently: true,
  })
  return diagramColors((name) => {
    if (!pen) return [128, 128, 128]
    pen.fillStyle = style.getPropertyValue(`--${name}`).trim()
    pen.fillRect(0, 0, 1, 1)
    const [r = 0, g = 0, b = 0] = pen.getImageData(0, 0, 1, 1).data
    return [r, g, b]
  }, style.colorScheme !== "light")
}

let shown: Colors | null = null
const listeners = new Set<() => void>()
let watcher: MutationObserver | null = null

export function watchColors(onChange: () => void): () => void {
  listeners.add(onChange)
  watcher ??= new MutationObserver(() => {
    const next = readNow()
    if (JSON.stringify(next) === JSON.stringify(shown)) return
    shown = next
    for (const tell of listeners) tell()
  })
  if (listeners.size === 1) {
    watcher.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class"] })
    shown = null
  }
  return () => {
    listeners.delete(onChange)
    if (listeners.size === 0) watcher?.disconnect()
  }
}

export function colorsNow(): Colors {
  shown ??= readNow()
  return shown
}
