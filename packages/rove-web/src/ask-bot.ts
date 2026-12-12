import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { botTab, isBot } from "./bots.ts"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { draftKey, getDraft, setDraft } from "./term-drafts.ts"
import { type MenuItem, page, toast } from "./ui.ts"

export function askBotMenu(model: AppModel, task: TaskRow, tab: TabRow | null): MenuItem[] {
  if (task.machine || task.archived || task.deleting || task.kind !== "task" || (tab && tab.kind !== "engine"))
    return []
  const available = (row: TaskRow) => isBot(row) && !row.machine && !row.archived && !row.deleting
  const bots = model.tasks.get()?.tasks.filter(available) ?? []
  if (!bots.length) return []
  return [
    {
      label: t("bots.askBot"),
      section: "open",
      children: bots.map((bot) => ({
        label: bot.label,
        run: () => {
          if (!model.tasks.get()?.tasks.some((row) => row.id === bot.id && available(row))) {
            toast(t("bots.botUnavailable"), "error")
            return
          }
          const target = botTab(model.tabs.get()[bot.id] ?? [])
          const key = draftKey(bot.id, target)
          const prompt = t(tab ? "bots.askBotTab" : "bots.askBotSession", { id: task.id, tab: tab?.id ?? "" })
          const prior = getDraft(key)
          if (!prior.trimEnd().endsWith(prompt)) setDraft(key, prior ? `${prior}\n\n${prompt}` : prompt)
          page.set(null)
          model.select(bot.id, target)
        },
      })),
    },
  ]
}
