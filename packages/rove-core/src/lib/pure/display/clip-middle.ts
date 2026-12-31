export const STRING_CLIP_CHARS = 16 * 1024

export function clipMiddle(value: string): string {
  if (value.length <= STRING_CLIP_CHARS) return value
  const points = [...value]
  const left = points.length - STRING_CLIP_CHARS
  if (left <= 0) return value
  const half = STRING_CLIP_CHARS / 2
  return `${points.slice(0, half).join("")}…[${left} chars clipped]…${points.slice(-half).join("")}`
}
