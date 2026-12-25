import { Row } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { useState } from "react"
import { EngineSetChip } from "../engine-pick/engine-chip.tsx"
import { setLabel, setPins, useEngineSets } from "../engine-pick/engine-set.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { useBotEngines, useKnownEngines } from "./bot-model.ts"

export function useNewBotEngine(model: AppModel) {
  const [chosen, setChosen] = useState<string>()
  const { engines, defaultEngine, effortLevels } = useBotEngines(model)
  const rows = useKnownEngines(model)
    .filter((e) => engines.includes(e.id) && e.ready !== false)
    .map((e) => ({ ...e, effortLevels: effortLevels?.[e.id] ?? e.effortLevels }))
  const row = defaultEngine ? (rows.find((e) => e.id === (chosen ?? defaultEngine)) ?? rows[0]) : undefined
  const sets = useEngineSets(rows, row?.id ?? "")
  return {
    args: row ? { engine: row.id, ...setPins(sets.set) } : {},
    label: row && setLabel(row, sets.set, row.name),
    keep: sets.keep,
    picker: row && (
      <Row label={t("bots.engine")}>
        <EngineSetChip engines={rows} sets={sets} onEngine={setChosen} look="form" />
      </Row>
    ),
  }
}
