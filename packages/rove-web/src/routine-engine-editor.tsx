import { type Automation, routineQueue } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import { IconArrowDown, IconArrowUp } from "@tabler/icons-react"
import { ChangeEngineDialog } from "./engine-dialog.tsx"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { errorMessage } from "./pages-kit.ts"
import { dialog, toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { Mark } from "./ui/glyph.tsx"
import { Swap } from "./ui/motion.tsx"

type Choice = { vendor: string; model?: string }
type Update = { engine: string; model: string; effort: string; engineFallback?: string }

export function routineEngineEditor(props: {
  model: AppModel
  routine: Automation
  defaultVendor?: string
  defaultList?: string
  engineNames: readonly { id: string; name: string }[]
  busy: boolean
  save: (update: Update) => Promise<void>
}) {
  const { routine, busy } = props
  let choices: Choice[]
  try {
    choices = routineQueue(routine, props.defaultList)
  } catch {
    choices = []
  }
  if (!choices.length) choices.push({ vendor: routine.vendor ?? props.defaultVendor ?? "claude", model: routine.model })
  const save = async (next: Choice[], effort?: string) => {
    const [primary, ...backups] = next
    if (!primary) return
    await props.save({
      engine: primary.vendor,
      model: primary.model ?? "",
      effort: effort ?? (primary.vendor === routine.vendor ? routine.modelEffort : "") ?? "",
      ...(routine.engineFallback === undefined && effort !== undefined
        ? {}
        : { engineFallback: backups.map((e) => [e.vendor, e.model].filter(Boolean).join(":")).join(",") }),
    })
  }
  const change = (index: number) => {
    const current = choices[index]
    dialog.set(
      <ChangeEngineDialog
        model={props.model}
        modelOnly={index !== 0}
        exclude={choices.filter((_, i) => i !== index).map((e) => e.vendor)}
        current={async () => ({
          engine: current?.vendor,
          model: current?.model,
          effort: index === 0 ? routine.modelEffort : undefined,
        })}
        onSet={async (pick) => {
          const next = [...choices]
          next[index] = { vendor: pick.engine.id, model: pick.model }
          await save(next, index === 0 ? (pick.effort ?? "") : undefined)
        }}
      />,
    )
  }
  const move = (from: number, to?: number) => {
    const next = [...choices]
    const [row] = next.splice(from, 1)
    if (row && to !== undefined) next.splice(to, 0, row)
    void save(next).catch((err) => toast(errorMessage(err), "error"))
  }
  const list = (
    <div className="flex min-w-0 flex-col gap-1.5">
      {choices.map((row, i) => {
        const label = i === 0 ? t("pages.routinePrimary") : t("pages.routineBackup", { n: i })
        const name = props.engineNames.find((e) => e.id === row.vendor)?.name ?? row.vendor
        const value = [name, row.model, i === 0 ? routine.modelEffort : null].filter(Boolean).join(" · ")
        return (
          <div key={row.vendor} className="flex min-w-0 items-center gap-2">
            <Swap on={i + value} className="min-w-0 flex-1 wrap-anywhere">
              <span className="mr-2 text-meta text-muted-foreground">{label}</span>
              {value}
            </Swap>
            <Button hit="tight" disabled={busy} onClick={() => change(i)}>
              {t("pages.routineChangeEngine")}
            </Button>
            {choices.length > 1 && (
              <div className="flex shrink-0 gap-1">
                <Button
                  variant="icon"
                  title={t("pages.routineEarlier")}
                  aria-label={t("pages.routineEarlier")}
                  disabled={busy || i === 0}
                  onClick={() => move(i, i - 1)}
                >
                  <IconArrowUp className="size-3.5" />
                </Button>
                <Button
                  variant="icon"
                  title={t("pages.routineLater")}
                  aria-label={t("pages.routineLater")}
                  disabled={busy || i === choices.length - 1}
                  onClick={() => move(i, i + 1)}
                >
                  <IconArrowDown className="size-3.5" />
                </Button>
                <Button
                  variant="icon"
                  title={t("pages.routineRemoveEngine")}
                  aria-label={t("pages.routineRemoveEngine")}
                  disabled={busy}
                  onClick={() => move(i)}
                >
                  <Mark is="x" />
                </Button>
              </div>
            )}
          </div>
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
