import { t } from "../i18n/index.ts"
import { weekdayDayClock } from "../lib/when.ts"
import { Mark } from "../ui/glyph.tsx"
import { formatStartsAt } from "./schedule-start.ts"

export function StartsChip({ at }: { at: string }) {
  const when = new Date(at)
  if (Number.isNaN(when.getTime())) return null
  const text = formatStartsAt(when)
  return (
    <span className="text-subtle" title={t("rail.startsAt", { time: weekdayDayClock(when) })}>
      <Mark is="clock" /> {text}
    </span>
  )
}
