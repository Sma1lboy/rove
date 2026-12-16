export function everyVisible(ms: number, fn: () => void): () => void {
  const tick = () => {
    if (typeof document === "undefined" || document.visibilityState === "visible") fn()
  }
  const timer = window.setInterval(tick, ms)
  const onVisibility = () => {
    if (document.visibilityState === "visible") fn()
  }
  document.addEventListener("visibilitychange", onVisibility)
  return () => {
    window.clearInterval(timer)
    document.removeEventListener("visibilitychange", onVisibility)
  }
}
