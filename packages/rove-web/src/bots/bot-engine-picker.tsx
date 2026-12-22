import { ReadOnlyRow, Row } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { useState } from "react"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { Select } from "../ui/controls/select.tsx"
import { useBotEngines, useKnownEngines } from "./bot-model.ts"

export function useNewBotEngine(model: AppModel) {
  const [chosen, setChosen] = useState<string>()
  const { engines, defaultEngine } = useBotEngines(model)
  const picks = useKnownEngines(model)
    .filter((e) => engines.includes(e.id) && e.ready !== false)
    .map((e) => ({ value: e.id, label: e.name }))
  const engine = defaultEngine && (picks.find((p) => p.value === (chosen ?? defaultEngine)) ?? picks[0])?.value
  const picker =
    engine &&
    (picks.length < 2 ? (
      <ReadOnlyRow label={t("bots.engine")} value={picks[0]?.label ?? engine} />
    ) : (
      <Row label={t("bots.engine")}>
        <Select label={t("bots.engine")} value={engine} picks={picks} onPick={setChosen} />
      </Row>
    ))
  const label = picks.find((p) => p.value === engine)?.label ?? engine
  return { engine, label, picker }
}
