import { en as automations } from "@sma1lboy/rove-core/i18n/messages/automations.ts"
import { en as common } from "@sma1lboy/rove-core/i18n/messages/common.ts"
import { en as kanban } from "@sma1lboy/rove-core/i18n/messages/kanban.ts"
import { en as keys } from "@sma1lboy/rove-core/i18n/messages/keys.ts"
import { en as tasks } from "@sma1lboy/rove-core/i18n/messages/tasks.ts"
import { en as update } from "@sma1lboy/rove-core/i18n/messages/update.ts"
import { en as workItems } from "@sma1lboy/rove-core/i18n/messages/workItems.ts"
import { en as worktrees } from "@sma1lboy/rove-core/i18n/messages/worktrees.ts"

export const tuiBaseEn = { automations, common, kanban, keys, tasks, update, workItems, worktrees } as const

export type TuiBase = typeof tuiBaseEn
