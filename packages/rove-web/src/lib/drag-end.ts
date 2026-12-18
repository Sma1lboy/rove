const ENDS = ["dragend", "pointermove", "pointerdown"] as const

export function whenDragEnds(end: () => void): void {
  const stop = () => {
    for (const type of ENDS) window.removeEventListener(type, stop, true)
    end()
  }
  for (const type of ENDS) window.addEventListener(type, stop, true)
}
