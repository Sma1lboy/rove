import type { TaskRow } from "rove-bridge/protocol"
import { chatsAsBot } from "../../bots/bots.ts"
import { t } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { openingWords, startedAt } from "../../new-session/opening-session.ts"
import { starts } from "../../new-session/start/starting.ts"
import { useSelector, useStore } from "../../store.ts"
import type { Entry } from "../transcript-data.ts"

const NOTHING: readonly Entry[] = []

export function useOpeningLine(
  model: AppModel,
  task: TaskRow,
  entries: readonly Entry[] = NOTHING,
): { readonly text: string; readonly since: number | undefined } | null {
  const opened = useSelector(openingWords, (all) => task.id in all)
  const start = useStore(starts)[task.id]
  const tab = useSelector(model.tabs, (all) => all[task.id]?.find((row) => row.kind === "engine"))
  if (!opened || chatsAsBot(task) || start?.error || tab?.exit || task.rowStatus?.kind === "needs-input") return null
  if (entries.some((entry) => entry.role === "assistant")) return null
  const waits = start && (!tab || tab.alive === null)
  const setsUp = waits || (start && tab?.engineAlive === false)
  const far = task.workspaceOn ?? task.machine?.label
  const text =
    waits && far
      ? t("newSession.startingOn", { machine: far })
      : setsUp && task.kind === "task"
        ? t("turn.folder")
        : t("turn.engine", { engine: task.engine?.name ?? "" })
  return { text, since: startedAt(task.id) }
}
