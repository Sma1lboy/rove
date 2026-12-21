import { intlLocale, t } from "@sma1lboy/rove-core/i18n/index.ts"
import { relativeBuckets } from "@sma1lboy/rove-core/lib/pure/display/relative-time.ts"

export function formatWhen(iso: string | undefined, now: number): string {
  if (!iso) return "—"
  const at = Date.parse(iso)
  if (!Number.isFinite(at)) return "—"
  const deltaMs = at - now
  const ahead = deltaMs >= 0
  const { minutes, hours } = relativeBuckets(Math.abs(deltaMs))
  if (minutes < 1) return t(ahead ? "automations.when.now" : "automations.when.justNow")
  if (minutes < 60) return t(ahead ? "automations.when.inMinutes" : "automations.when.minutesAgo", { n: minutes })
  if (hours < 24) return t(ahead ? "automations.when.inHours" : "automations.when.hoursAgo", { n: hours })
  return new Date(at).toLocaleDateString(intlLocale())
}

export function formatRunStatus(status: string, translate: (key: string) => string): string {
  const key = `automations.runStatus.${status}`
  const label = translate(key)
  return label === key ? status : label
}
