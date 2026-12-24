export function relativeBuckets(absMs: number): { minutes: number; hours: number; days: number } {
  const minutes = Math.floor(absMs / 60_000)
  const hours = Math.floor(minutes / 60)
  return { minutes, hours, days: Math.floor(hours / 24) }
}

function ageParts(ms: number, nowMs: number): [number, "second" | "minute" | "hour" | "day"] {
  const delta = Math.max(0, nowMs - ms)
  const { minutes, hours, days } = relativeBuckets(delta)
  if (minutes < 1) return [Math.floor(delta / 1000), "second"]
  if (hours < 1) return [minutes, "minute"]
  if (days < 1) return [hours, "hour"]
  return [days, "day"]
}

export function relativeAge(ms: number, nowMs: number = Date.now()): string {
  const [count, unit] = ageParts(ms, nowMs)
  return `${count}${unit[0]}`
}

export function relativeAgo(ms: number, locale: string, nowMs: number = Date.now()): string {
  const [count, unit] = ageParts(ms, nowMs)
  const words = new Intl.RelativeTimeFormat(locale, { style: "narrow" }).format(-count, unit)
  return words.replace(/(\d)(?=\p{Script=Han})/u, "$1 ")
}
