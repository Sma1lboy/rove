import {
  type ComposerDraft,
  buildEventTriggerFromDraft,
  draftTriggerMode,
} from "@sma1lboy/rove-core/automations/automation-composer-core.ts"
import { botTab, isBot } from "./bots.ts"
import type { AppModel } from "./model.ts"

export function routineDestination(model: AppModel, id?: string) {
  if (!id) return
  const task = model.tasks.get()?.tasks.find((row) => row.id === id && !row.deleting && !row.archived && isBot(row))
  if (!task) return
  const tabId = model.engineTarget(id).tabId ?? botTab(model.tabs.get()[id] ?? [])
  return { repo: task.repo, target: { kind: "existing-tab" as const, taskId: id, tabId } }
}

export function routineCreateArgs(draft: ComposerDraft) {
  const mode = draftTriggerMode(draft)
  const trigger =
    mode === "event" ? buildEventTriggerFromDraft(draft.eventKind ?? "ci_failed", draft.eventFilter) : null
  return {
    ...(draft.repo === null ? {} : { repo: draft.repo }),
    name: draft.name,
    prompt: draft.prompt,
    ...(trigger
      ? {
          event: trigger.kind,
          ...(trigger.filter?.branch ? { eventBranch: trigger.filter.branch } : {}),
          ...(trigger.filter?.event ? { eventName: trigger.filter.event } : {}),
          ...(trigger.filter?.action ? { eventAction: trigger.filter.action } : {}),
        }
      : { schedule: draft.schedule }),
    ...(draft.target ? { targetTask: draft.target.taskId, targetTab: draft.target.tabId } : {}),
  }
}
