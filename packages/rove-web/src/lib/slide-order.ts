export interface Slot {
  readonly start: number
  readonly size: number
}

export function moveTo<T>(items: readonly T[], item: T, to: number): T[] {
  const rest = items.filter((x) => x !== item)
  rest.splice(to, 0, item)
  return rest
}

export function slotAt(slots: readonly Slot[], at: number): number {
  const hit = slots.findIndex((slot) => at < slot.start + slot.size)
  return hit < 0 ? slots.length - 1 : hit
}

export function slideOffsets(
  ids: readonly string[],
  preview: readonly string[],
  slots: readonly Slot[],
): Map<string, number> {
  const out = new Map<string, number>()
  let at = slots[0]?.start ?? 0
  for (const id of preview) {
    const slot = slots[ids.indexOf(id)]
    if (!slot) return new Map()
    if (at !== slot.start) out.set(id, at - slot.start)
    at += slot.size
  }
  return out
}
