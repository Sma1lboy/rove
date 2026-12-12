function focusStop(root: HTMLElement, field: string): void {
  const el = root.querySelector<HTMLElement>(`[data-field="${field}"]`)
  const target = el?.matches("input, textarea, button") ? el : el?.querySelector<HTMLElement>("[tabindex='0']")
  target?.focus()
}

export function cycleStop(root: HTMLElement, stops: readonly string[], dir: 1 | -1): void {
  const here = document.activeElement?.closest("[data-field]")?.getAttribute("data-field")
  const at = stops.findIndex((stop) => stop === here)
  const next = at < 0 ? 0 : (at + dir + stops.length) % stops.length
  const stop = stops[next]
  if (stop) focusStop(root, stop)
}
