import { useState } from "react"
import { useBotEngines, useKnownEngines } from "./bot-model.ts"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { BOT_ROW_SUB } from "./ui/bot.ts"
import { Segmented } from "./ui/segmented.tsx"

export function useNewBotEngine(model: AppModel) {
  const [chosen, setChosen] = useState<string>()
  const { engines, defaultEngine } = useBotEngines(model)
  const picks = useKnownEngines(model)
    .filter((e) => engines.includes(e.id) && e.ready !== false)
    .map((e) => ({ value: e.id, label: e.name }))
  const engine = defaultEngine && (picks.find((p) => p.value === (chosen ?? defaultEngine)) ?? picks[0])?.value
  const picker = engine && (
    <div className="flex flex-none items-center justify-center gap-2">
      <span className={BOT_ROW_SUB}>{t("bots.engine")}</span>
      <Segmented label={t("bots.engine")} value={engine} picks={picks} onPick={setChosen} />
    </div>
  )
  return { engine, picker }
}
