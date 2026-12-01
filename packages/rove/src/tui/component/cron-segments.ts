import { describeCronWith } from "@sma1lboy/rove-core/automations/cron-core.ts"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"

export {
  CRON_SEGMENTS,
  type CronSegment,
  DOW_CODES,
  joinCron,
  ladderFor,
  moveSegmentCursor,
  setSegment,
  splitCron,
  stepSegment,
} from "@sma1lboy/rove-core/automations/cron-core.ts"

export function describeCron(expression: string): string | null {
  return describeCronWith(expression, t)
}
