import { type Automation, routineQueue } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Swap } from "@sma1lboy/rove-ui/motion.tsx"
import { EngineDialog } from "../engine-pick/engine-dialog.tsx"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { errorMessage } from "../mods/pages-kit.ts"
import { dialog, toast } from "../ui.ts"

type Choice = { vendor: string; model?: string }
type Update = { engine: string; model: string; effort: string; engineFallback?: string }

function EngineChoiceRow(props: {
  row: Choice
  index: number
  total: number
  label: string
  value: string
  busy: boolean
  onChange: () => void
  onMove: (to?: number) => void
}) {
  const { row, index, total, label, value, busy } = props
  return (
    <div key={row.vendor} className="flex min-w-0 items-center gap-2">
      <Swap on={index + value} className="min-w-0 flex-initial wrap-anywhere">
        <span className="mr-2 text-meta text-muted-foreground">{label}</span>
        {value}
      </Swap>
      <Button variant="link" disabled={busy} onClick={props.onChange}>
        {t("pages.routineChangeEngine")}
      </Button>
      {total > 1 && (
        <div className="ml-auto flex shrink-0 gap-1">
          <Button
            variant="icon"
            title={t("pages.routineEarlier")}
            aria-label={t("pages.routineEarlier")}
            disabled={index === 0}
            onClick={() => props.onMove(index - 1)}
          >
            <Icon name="arrow-up" />
          </Button>
          <Button
            variant="icon"
            title={t("pages.routineLater")}
            aria-label={t("pages.routineLater")}
            disabled={index === total - 1}
            onClick={() => props.onMove(index + 1)}
          >
            <Icon name="arrow-down" />
          </Button>
          <Button
            variant="icon"
            title={t("pages.routineRemoveEngine")}
            aria-label={t("pages.routineRemoveEngine")}
            onClick={() => props.onMove()}
          >
            <Mark is="x" />
          </Button>
        </div>
      )}
    </div>
  )
}

export function routineEngineEditor(props: {
  model: AppModel
  routine: Automation
  defaultVendor?: string
  defaultList?: string
  engineNames: readonly { id: string; name: string }[]
  busy: boolean
  save: (update: Update) => Promise<void>
  reorder: (update: Update) => Promise<void>
}) {
  const { routine, busy } = props
  let choices: Choice[]
  try {
    choices = routineQueue(routine, props.defaultList)
  } catch {
    choices = []
  }
  if (!choices.length) choices.push({ vendor: routine.vendor ?? props.defaultVendor ?? "claude", model: routine.model })
  const fieldsOf = (next: Choice[], effort?: string): Update => {
    const [primary, ...backups] = next
    return {
      engine: primary?.vendor ?? routine.vendor ?? props.defaultVendor ?? "claude",
      model: primary?.model ?? "",
      effort: effort ?? (primary?.vendor === routine.vendor ? routine.modelEffort : "") ?? "",
      ...(routine.engineFallback === undefined && effort !== undefined
        ? {}
        : { engineFallback: backups.map((e) => [e.vendor, e.model].filter(Boolean).join(":")).join(",") }),
    }
  }
  const save = async (next: Choice[], effort?: string) => {
    if (!next[0]) return
    await props.save(fieldsOf(next, effort))
  }
  const change = (index: number) => {
    const current = choices[index]
    dialog.set(
      <EngineDialog
        model={props.model}
        modelOnly={index !== 0}
        exclude={choices.filter((_, i) => i !== index).map((e) => e.vendor)}
        start={{
          engine: current?.vendor,
          model: current?.model,
          effort: index === 0 ? routine.modelEffort : undefined,
        }}
        onSet={async (pick) => {
          const next = [...choices]
          next[index] = { vendor: pick.engine, ...(pick.model ? { model: pick.model } : {}) }
          await save(next, index === 0 ? pick.effort : undefined)
        }}
      />,
    )
  }
  const move = (from: number, to?: number) => {
    const next = [...choices]
    const [row] = next.splice(from, 1)
    if (row && to !== undefined) next.splice(to, 0, row)
    if (!next[0]) return
    void props.reorder(fieldsOf(next)).catch((err) => toast(errorMessage(err), "error"))
  }
  const list = (
    <div className="flex min-w-0 flex-col gap-2">
      {choices.map((row, i) => {
        const label = i === 0 ? t("pages.routinePrimary") : t("pages.routineBackup", { n: i })
        const name = props.engineNames.find((e) => e.id === row.vendor)?.name ?? row.vendor
        const value = [name, row.model, i === 0 ? routine.modelEffort : null].filter(Boolean).join(" · ")
        return (
          <EngineChoiceRow
            key={row.vendor}
            row={row}
            index={i}
            total={choices.length}
            label={label}
            value={value}
            busy={busy}
            onChange={() => change(i)}
            onMove={(to) => move(i, to)}
          />
        )
      })}
      <Button
        variant="link"
        className="inline-flex items-center gap-1 self-start"
        disabled={busy}
        onClick={() => change(choices.length)}
      >
        <Mark is="plus" />
        {t("pages.routineAddBackup")}
      </Button>
    </div>
  )
  return { list, change }
}
