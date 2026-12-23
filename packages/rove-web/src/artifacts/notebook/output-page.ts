const MOST_HEIGHT = 720
const HEIGHT_KEY = "output-height"

const REPORT = `<script>(() => {
  const root = document.documentElement
  const tell = () => {
    const height = root.scrollHeight > innerHeight ? root.scrollHeight : Math.ceil(root.getBoundingClientRect().height)
    parent.postMessage({ rove: "page", scroll: 0, place: { "${HEIGHT_KEY}": [height, 0] } }, "*")
  }
  new ResizeObserver(tell).observe(root)
  addEventListener("load", tell)
})()</script>`

export function outputPage(html: string, setups: readonly string[], ink: string): string {
  const style = `<style>
:where(html, body) { margin: 0; background: transparent; }
:where(body) { color: ${ink}; font: 13px/1.45 system-ui, sans-serif; }
:where(table) { border: 0; border-collapse: collapse; font-variant-numeric: tabular-nums; }
:where(th, td) { border: 0; padding: 4px 10px; text-align: right; vertical-align: top; }
:where(thead) { border-bottom: 1px solid color-mix(in srgb, currentColor 35%, transparent); }
:where(tbody tr:nth-child(even)) { background: color-mix(in srgb, currentColor 5%, transparent); }
:where(img, svg) { max-width: 100%; }
:where(pre) { margin: 0; }
</style>`
  return `${style}${REPORT}${setups.join("")}<div style="overflow-x:auto">${html}</div>`
}

export function saidHeight(data: unknown): number | null {
  const place = (data as { rove?: unknown; place?: Record<string, unknown> } | null)?.place
  const said = place?.[HEIGHT_KEY]
  const height = Array.isArray(said) ? said[0] : null
  return typeof height === "number" && height >= 0 ? Math.min(Math.ceil(height), MOST_HEIGHT) : null
}
