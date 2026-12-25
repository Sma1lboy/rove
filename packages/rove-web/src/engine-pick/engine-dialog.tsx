import { DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useEffect, useState } from "react"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { offeredEngines } from "../new-session/new-session.ts"
import { DialogActions, DialogShell, useSubmit } from "../ui/controls/dialogs.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
import { HINT } from "../ui/controls/text.ts"
import { EnginePanel } from "./engine-panel.tsx"
import { panelRows } from "./engine-rows.ts"
import { type EngineSet, type PickerEngine, sameSet, useEngineSets } from "./engine-set.ts"

export function EngineDialog(props: {
  model: AppModel
  exclude?: readonly string[]
  modelOnly?: boolean
  start: Partial<EngineSet>
  onSet: (pick: EngineSet) => Promise<void>
}) {
  const { model, start } = props
  const [engines, setEngines] = useState<readonly PickerEngine[] | null>(null)
  const [picked, setPicked] = useState(start.engine)
  const [failed, setFailed] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const { busy, error, submit } = useSubmit()

  // biome-ignore lint/correctness/useExhaustiveDependencies: read as the dialog opens and on retry
  useEffect(() => {
    setFailed(null)
    model.client.request<{ engines: PickerEngine[] }>("engines.list", { all: true }).then(
      (list) =>
        setEngines(
          offeredEngines(list.engines, start.engine).filter(
            (e) => !props.exclude?.includes(e.id) && (e.ready !== false || e.id === start.engine),
          ),
        ),
      (e) => setFailed(e instanceof Error ? e.message : String(e)),
    )
  }, [model, attempt])

  const rows = engines ?? []
  const engine = rows.find((e) => e.id === picked) ?? rows[0]
  const sets = useEngineSets(rows, engine?.id ?? "", start.engine ? start : undefined)
  const apply = () =>
    submit(async () => {
      if (!engine) return
      const { model = "", effort = "" } = start
      if (sameSet(sets.set, { engine: start.engine ?? "", model, effort })) return
      await props.onSet(props.modelOnly ? { ...sets.set, effort: "" } : sets.set)
      sets.keep()
    })

  return (
    <DialogShell title={t("enginePick.title")} wide>
      <form
        className={DIALOG_BODY}
        onSubmit={(e) => {
          e.preventDefault()
          void apply()
        }}
      >
        {!engines && (
          <SectionPending
            failed={failed !== null}
            error={failed ?? ""}
            rows={4}
            row="h-9"
            onRetry={() => setAttempt((n) => n + 1)}
          />
        )}
        {engines && !engine && <p className={HINT}>{t("pages.noOtherEngines")}</p>}
        {engine && (
          <EnginePanel
            engines={panelRows(rows)}
            sets={sets}
            onEngine={setPicked}
            modelOnly={props.modelOnly}
            autoFocus
            onEnter={() => void apply()}
          />
        )}
        <ErrorLine>{error}</ErrorLine>
        <DialogActions busy={busy || !engine} submitLabel={t("taskops.set")} />
      </form>
    </DialogShell>
  )
}
