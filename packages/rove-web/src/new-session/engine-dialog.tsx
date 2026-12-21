import { CHOICES, DIALOG_BODY, INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Legend } from "@sma1lboy/rove-ui/legend.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { useEffect, useState } from "react"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { sentenceCase } from "../mods/pages-kit.ts"
import { tc } from "../shell/tui-copy.ts"
import { dialog, toast } from "../ui.ts"
import type { EngineIconData } from "../ui/brand/engine-icon.tsx"
import { DialogActions, DialogShell, useSubmit } from "../ui/controls/dialogs.tsx"
import { CHIPS_ROW, FIELD, FIELD_LABEL, chipClass } from "../ui/controls/form.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { HINT } from "../ui/controls/text.ts"
import { GLYPH, ROW_TITLE, rowClass } from "../ui/rail/row.ts"
import { offeredEngines } from "./new-session.ts"

export interface PickerEngine {
  readonly icon?: EngineIconData
  readonly id: string
  readonly name: string
  readonly ready?: boolean
  readonly enabled?: boolean
  readonly effortLevels?: readonly string[]
  readonly acceptsModel?: boolean
  readonly models?: ReadonlyArray<{ readonly id: string; readonly label?: string }> | null
}

export interface EngineCurrent {
  readonly engine?: string
  readonly effort?: string
  readonly model?: string
}

export interface EnginePick {
  readonly engine: PickerEngine
  readonly effort?: string
  readonly model?: string
}

function seedEffort(engine: PickerEngine | undefined, current: string | undefined): string {
  const level = current?.trim() ?? ""
  return level && engine?.effortLevels?.includes(level) ? level : ""
}

export function ChangeEngineDialog(props: {
  model: AppModel
  exclude?: readonly string[]
  modelOnly?: boolean
  current: () => Promise<EngineCurrent>
  onSet: (pick: EnginePick) => Promise<void>
}) {
  const { model } = props
  const [engines, setEngines] = useState<readonly PickerEngine[]>([])
  const [current, setCurrent] = useState<EngineCurrent>({})
  const [pick, setPick] = useState("")
  const [effort, setEffort] = useState("")
  const [modelText, setModelText] = useState("")
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const { busy, error, submit } = useSubmit()

  // biome-ignore lint/correctness/useExhaustiveDependencies: read as the dialog opens and on retry
  useEffect(() => {
    setFailed(null)
    const fail = (e: unknown) => setFailed(e instanceof Error ? e.message : String(e))
    void Promise.all([
      model.client.request<{ engines: PickerEngine[] }>("engines.list", { all: true }),
      props.current(),
    ]).then(([list, got]) => {
      const usable = offeredEngines(list.engines, got.engine).filter(
        (e) => !props.exclude?.includes(e.id) && (e.ready !== false || e.id === got.engine),
      )
      const start = usable.find((e) => e.id === got.engine) ?? usable[0]
      setEngines(usable)
      setCurrent(got)
      setPick(start?.id ?? "")
      setEffort(seedEffort(start, got.effort))
      setModelText(start?.id === got.engine ? (got.model ?? "") : "")
      setLoaded(true)
    }, fail)
  }, [model, attempt])

  const engine = engines.find((e) => e.id === pick)
  const levels = props.modelOnly ? [] : (engine?.effortLevels ?? [])
  const choices = levels.length > 0 ? ["", ...levels] : []
  const suggestions = (engine?.models ?? [])
    .map((m) => m.id)
    .filter((id) => id.toLowerCase().includes(modelText.trim().toLowerCase()) && id !== modelText.trim())
    .slice(0, 6)

  const choose = (id: string) => {
    setPick(id)
    const next = engines.find((e) => e.id === id)
    setEffort(seedEffort(next, id === current.engine ? current.effort : undefined))
    setModelText(id === current.engine ? (current.model ?? "") : "")
  }
  const move = (delta: 1 | -1) => {
    const at = engines.findIndex((e) => e.id === pick)
    const next = engines[Math.max(0, Math.min(engines.length - 1, at + delta))]
    if (next) choose(next.id)
  }
  const stepEffort = (delta: 1 | -1) => {
    if (choices.length === 0) return
    const at = Math.max(0, choices.indexOf(effort))
    setEffort(choices[Math.max(0, Math.min(choices.length - 1, at + delta))] ?? "")
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    const inInput = e.target instanceof HTMLInputElement
    if (e.key === "ArrowUp" && !inInput) move(-1)
    else if (e.key === "ArrowDown" && !inInput) move(1)
    else if ((e.key === "ArrowLeft" || e.key === "h") && !inInput) stepEffort(-1)
    else if ((e.key === "ArrowRight" || e.key === "l") && !inInput) stepEffort(1)
    else return
    e.preventDefault()
  }

  const apply = () =>
    submit(async () => {
      if (!engine) return
      const nextEffort = levels.length > 0 ? effort : undefined
      const nextModel = engine.acceptsModel ? modelText.trim() : undefined
      const same =
        engine.id === current.engine &&
        (nextEffort === undefined || nextEffort === (current.effort ?? "")) &&
        (nextModel === undefined || nextModel === (current.model ?? ""))
      if (same) return
      await props.onSet({
        engine,
        ...(nextEffort === undefined ? {} : { effort: nextEffort }),
        ...(nextModel === undefined ? {} : { model: nextModel }),
      })
    })

  return (
    <DialogShell title={tc("tasks", "changeEngine.title")} wide>
      <form
        className={DIALOG_BODY}
        onKeyDown={onKeyDown}
        onSubmit={(e) => {
          e.preventDefault()
          void apply()
        }}
      >
        {!loaded && (
          <SectionPending
            failed={failed !== null}
            error={failed ?? ""}
            rows={4}
            row="h-9"
            onRetry={() => setAttempt((n) => n + 1)}
          />
        )}
        {loaded && (
          <ul className={`${CHOICES} ${staleClass(false)}`} aria-label={tc("tasks", "changeEngine.title")}>
            {engines.map((e) => (
              <li key={e.id}>
                <button
                  type="button"
                  aria-pressed={e.id === pick}
                  className={rowClass({ selected: e.id === pick })}
                  onClick={() => choose(e.id)}
                >
                  <span className={`${GLYPH} text-primary`}>{e.id === pick && <Mark is="dot" />}</span>
                  <span className={ROW_TITLE}>{e.name}</span>
                  {e.id === current.engine && (
                    <span className="text-muted-foreground">{tc("tasks", "changeEngine.current")}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
        {loaded && !engine && <p className={HINT}>{t("pages.noOtherEngines")}</p>}
        {loaded && engine && engine.acceptsModel && (
          <label className={FIELD}>
            <span className={`${FIELD_LABEL}`}>{sentenceCase(tc("tasks", "engineModel.label"))}</span>
            <input
              className={INPUT}
              spellCheck={false}
              placeholder={tc("tasks", "engineModel.placeholder")}
              value={modelText}
              onChange={(e) => setModelText(e.target.value)}
            />
            {suggestions.length > 0 && (
              <div className={CHIPS_ROW}>
                {suggestions.map((id) => (
                  <button key={id} type="button" className={chipClass()} onClick={() => setModelText(id)}>
                    {id}
                  </button>
                ))}
              </div>
            )}
          </label>
        )}
        {choices.length > 0 && (
          <div className={FIELD}>
            <span className={`${FIELD_LABEL}`}>{sentenceCase(tc("tasks", "changeEngine.effortLabel"))}</span>
            <div className={CHIPS_ROW}>
              {choices.map((level) => (
                <button
                  key={level || "default"}
                  type="button"
                  aria-pressed={level === effort}
                  className={chipClass(level === effort)}
                  onClick={() => setEffort(level)}
                >
                  {level === "" ? tc("tasks", "changeEngine.noEffort") : level}
                </button>
              ))}
            </div>
          </div>
        )}
        <p className={`keys-only ${HINT}`}>
          <Legend
            text={[
              tc("tasks", "changeEngine.footer.engine"),
              ...(engine?.acceptsModel ? [tc("tasks", "changeEngine.footer.model")] : []),
              ...(choices.length > 0 ? [tc("tasks", "changeEngine.footer.effort")] : []),
              tc("tasks", "changeEngine.footer.set"),
              tc("tasks", "changeEngine.footer.cancel"),
            ].join(" · ")}
          />
        </p>
        <ErrorLine>{error}</ErrorLine>
        <DialogActions busy={busy || !loaded} submitLabel={t("taskops.set")} />
      </form>
    </DialogShell>
  )
}

export function openChangeEngine(model: AppModel, taskId: string): void {
  dialog.set(
    <ChangeEngineDialog
      model={model}
      current={async () => (await model.client.request<{ task: EngineCurrent }>("task.get", { taskId })).task}
      onSet={async (pick) => {
        await model.client.request("task.setEngine", {
          taskId,
          engine: pick.engine.id,
          ...(pick.effort === undefined ? {} : { effort: pick.effort }),
          ...(pick.model === undefined ? {} : { model: pick.model }),
        })
        toast(tc("tasks", "toast.engineSwitched", { engine: pick.engine.name }))
      }}
    />,
  )
}
