import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { openDiff } from "../panels/panel-state.ts"
import type { MenuItem } from "../ui.ts"
import { hasNoRepo } from "./code-home.ts"

export function openChanges(task: TaskRow, path: string): void {
  if (!hasNoRepo(task)) openDiff({ taskId: task.id, path, scope: "working" }, true)
}

export const changesItem = (task: TaskRow, path: string): MenuItem[] =>
  hasNoRepo(task)
    ? []
    : [{ label: t("files.menu.diff"), key: "d", section: "open", run: () => openChanges(task, path) }]
