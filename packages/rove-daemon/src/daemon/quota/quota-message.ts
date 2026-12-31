import type { EngineActivityDetail } from "../contracts/attention-contracts.ts"

export function normalizeLimit(detail: EngineActivityDetail | undefined) {
  if (!detail?.note || detail.failure === "billing") return detail
  if (
    !/\bindividual quota reached\b|\b(?:hit|reached) your (?:\d+-hour|usage|weekly|session) limit\b|\busage limit (?:reached|exceeded)\b/i.test(
      detail.note,
    )
  )
    return detail
  return { ...detail, failure: "rate_limit" as const }
}

export function messageResetAt(note: string, now: number): number | null {
  const duration = /\b(?:resets?|try again) in\s+(?:(\d+)h\s*)?(?:(\d+)m\s*)?(?:(\d+)s)?(?=[.\s]|$)/i.exec(note)
  if (duration) {
    const seconds = Number(duration[1] ?? 0) * 3600 + Number(duration[2] ?? 0) * 60 + Number(duration[3] ?? 0)
    if (seconds > 0 && seconds <= 604800) return now + seconds * 1000
  }
  const dated = /\btry again at ([a-z]{3}) (\d{1,2})(?:st|nd|rd|th), (\d{4}) (\d{1,2}:[0-5]\d [ap]m)\b/i.exec(note)
  if (dated) {
    const at = Date.parse(`${dated[1]} ${dated[2]}, ${dated[3]} ${dated[4]}`)
    return at > now ? at : null
  }
  const clock = /\b(?:resets?(?: at)?|try again at)\s+(\d{1,2})(?::([0-5]\d))?\s*([ap]m)\b(?:\s*\(([^)]+)\))?/i.exec(
    note,
  )
  if (!clock || Number(clock[1]) < 1 || Number(clock[1]) > 12) return null
  const target = ((Number(clock[1]) % 12) + (/pm/i.test(clock[3]!) ? 12 : 0)) * 60 + Number(clock[2] ?? 0)
  try {
    const fmt = new Intl.DateTimeFormat("en-GB", {
      timeZone: clock[4],
      hourCycle: "h23",
      hour: "2-digit",
      minute: "2-digit",
    })
    let at = Math.floor(now / 60000) * 60000
    for (let i = 0; i < 3; i++) {
      const [h, m] = fmt.format(at).split(":").map(Number)
      const delta = target - h! * 60 - m!
      if (delta === 0 && at > now) return at
      at += (delta > 0 ? delta : delta + 1440) * 60000
    }
  } catch {
    return null
  }
  return null
}
