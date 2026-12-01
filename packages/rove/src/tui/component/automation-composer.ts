import { type SchedulePreview, previewScheduleWith } from "@sma1lboy/rove-core/automations/cron-core.ts"
import { intlLocale, t } from "@sma1lboy/rove-core/i18n/index.ts"

export {
  AUTOMATION_EVENT_KINDS,
  COMPOSER_FIELDS,
  type AutomationEventKind,
  type AutomationEventTrigger,
  type ComposerDraft,
  type ComposerField,
  type ComposerTriggerMode,
  EMPTY_DRAFT,
  buildEventTriggerFromDraft,
  canSubmitDraft,
  draftTriggerMode,
  firstIncompleteField,
  nextComposerField,
} from "@sma1lboy/rove-core/automations/automation-composer-core.ts"
export type { SchedulePreview } from "@sma1lboy/rove-core/automations/cron-core.ts"

export function previewSchedule(expression: string, nowMs: number): SchedulePreview {
  return previewScheduleWith(expression, nowMs, t, intlLocale())
}
