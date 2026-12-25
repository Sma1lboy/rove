import { INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { type KeyboardEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import { EngineIcon } from "../ui/brand/engine-icon.tsx"
import { type Chip, ChipRow } from "../ui/controls/chip-row.tsx"
import { FIELD, FIELD_LABEL } from "../ui/controls/form.ts"
import { HINT } from "../ui/controls/text.ts"
import { type EngineSet, type EngineSets, type PanelEngine, modelLabel } from "./engine-set.ts"

const SHOWN = 8

export interface EngineCompare {
  readonly on: boolean
  readonly ids: readonly string[]
  toggle(id: string): void
}

function Part({ label, side, children }: { label: string; side?: ReactNode; children: ReactNode }) {
  return (
    <div className={FIELD}>
      <div className="flex min-w-0 items-center gap-3">
        <span className={`${FIELD_LABEL} flex-none`}>{label}</span>
        {side}
      </div>
      {children}
    </div>
  )
}

function useSteadyHeight() {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = box.current
    if (el) el.style.minHeight = `${Math.max(Number.parseFloat(el.style.minHeight) || 0, el.offsetHeight)}px`
  })
  return box
}

function ModelPart(props: {
  engine: PanelEngine
  value: string
  defaultNote?: string
  onChange: (model: string) => void
  onEnter?: () => void
}) {
  const { engine, value } = props
  const [query, setQuery] = useState("")
  const typed = query.trim()
  const words = typed.toLowerCase()
  const models = (engine.models ?? []).map((m) => ({ id: m.id, label: modelLabel(engine, m.id) }))
  const hits = models.filter((m) => !words || `${m.id}\n${m.label}`.toLowerCase().includes(words))
  const shown: Chip[] = hits.slice(0, SHOWN)
  if (!typed && value && !shown.some((m) => m.id === value))
    shown.unshift({ id: value, label: modelLabel(engine, value) })
  if (!typed && !engine.needsModel) shown.unshift({ id: "", label: t("enginePick.default"), note: props.defaultNote })
  if (typed && !models.some((m) => m.id === typed))
    shown.push({ id: typed, label: t("enginePick.use", { model: typed }), dim: hits.length > 0 })
  const pick = (id: string) => {
    setQuery("")
    props.onChange(id)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === "Escape" && query) {
      e.preventDefault()
      e.stopPropagation()
      e.nativeEvent.stopImmediatePropagation()
      return setQuery("")
    }
    if (e.key !== "Enter") return
    e.preventDefault()
    e.stopPropagation()
    if (!typed) return props.onEnter?.()
    const first = models.find((m) => m.id === typed) ?? shown[0]
    if (first) pick(first.id)
  }
  const rest = hits.length - SHOWN
  const hint = t(models.length > 0 ? "enginePick.search" : "enginePick.type")
  return (
    <Part
      label={t("enginePick.model")}
      side={
        <input
          className={`${INPUT} min-w-0 flex-1`}
          data-field="model"
          aria-label={hint}
          placeholder={hint}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          maxLength={200}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
        />
      }
    >
      <ChipRow
        label={t("enginePick.model")}
        field="models"
        value={value}
        choices={shown}
        onChange={pick}
        onEnter={props.onEnter}
      />
      {rest > 0 && <p className={`${HINT} m-0`}>{t("enginePick.more", { count: rest })}</p>}
      {engine.needsModel && !value && <p className={`${HINT} m-0`}>{t("enginePick.needsModel")}</p>}
    </Part>
  )
}

function EngineSettings(props: {
  engine: PanelEngine
  set: EngineSet
  modelOnly?: boolean
  defaultNote?: string
  onChange: (set: EngineSet) => void
  onEnter?: () => void
}) {
  const { engine, set, onChange } = props
  if (engine.bare) return null
  if (engine.why) return <p className={`${HINT} m-0`}>{engine.why}</p>
  const levels = engine.effortLevels
  return (
    <>
      {engine.acceptsModel === false ? (
        <Part label={t("enginePick.model")}>
          <p className={`${HINT} m-0`}>{t("enginePick.noModel")}</p>
        </Part>
      ) : (
        <ModelPart
          engine={engine}
          value={set.model}
          defaultNote={props.defaultNote}
          onChange={(model) => onChange({ ...set, model })}
          onEnter={props.onEnter}
        />
      )}
      {!props.modelOnly && levels && (
        <Part label={t("enginePick.effort")}>
          {levels.length === 0 ? (
            <p className={`${HINT} m-0`}>{t("enginePick.noEffort")}</p>
          ) : (
            <ChipRow
              label={t("enginePick.effort")}
              field="effort"
              value={set.effort}
              choices={["", ...levels].map((id) => ({ id, label: id || t("enginePick.default") }))}
              onChange={(effort) => onChange({ ...set, effort })}
              onEnter={props.onEnter}
            />
          )}
        </Part>
      )}
    </>
  )
}

export function EnginePanel(props: {
  engines: readonly PanelEngine[]
  sets: EngineSets
  onEngine: (id: string) => void
  modelOnly?: boolean
  compare?: EngineCompare
  defaultNote?: string
  autoFocus?: boolean
  onEnter?: () => void
}) {
  const { engines, sets, compare } = props
  const first = useRef<HTMLButtonElement>(null)
  const autoFocus = useRef(props.autoFocus)
  useEffect(() => {
    if (autoFocus.current) first.current?.focus({ preventScroll: true })
  }, [])
  const box = useSteadyHeight()
  const several = compare?.on === true
  const ids = several ? engines.map((e) => e.id).filter((id) => compare.ids.includes(id)) : [sets.set.engine]
  return (
    <>
      <Part label={t("enginePick.engine")}>
        <ChipRow
          chosenRef={first}
          label={t("enginePick.engine")}
          field="engines"
          value={sets.set.engine}
          {...(several ? { values: compare.ids } : {})}
          choices={engines.map((e) => ({
            id: e.id,
            label: e.name,
            mark: e.bare ? undefined : <EngineIcon icon={e.icon} seed={e.name} />,
            dim: e.ready === false,
            note: e.note,
            warn: !e.gone,
            disabled: e.gone,
          }))}
          onChange={several ? compare.toggle : props.onEngine}
          onEnter={props.onEnter}
        />
      </Part>
      <div ref={box} className="flex flex-col gap-3">
        {ids.map((id) => {
          const engine = engines.find((e) => e.id === id)
          if (!engine || engine.bare) return null
          return (
            <div key={id} data-engine={id} className="flex flex-col gap-3 motion-safe:animate-blur-in">
              {several && (
                <span className="flex items-center gap-1.5 border-t-hairline border-t-border pt-3 font-sans text-meta font-medium">
                  <EngineIcon icon={engine.icon} seed={engine.name} />
                  {engine.name}
                </span>
              )}
              <EngineSettings
                engine={engine}
                set={sets.of(id)}
                modelOnly={props.modelOnly}
                defaultNote={several ? undefined : props.defaultNote}
                onChange={sets.change}
                onEnter={props.onEnter}
              />
            </div>
          )
        })}
      </div>
    </>
  )
}

export function PanelFrame({ foot, children }: { foot?: ReactNode; children: ReactNode }) {
  const label = useId()
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset does not lay out as a flex column in every browser
    <div
      role="group"
      aria-labelledby={label}
      data-engine-panel
      className="flex min-h-0 w-[52ch] max-w-full flex-col font-sans text-meta w-narrow:w-full"
      onKeyDown={(e) => {
        if (e.key === "Tab" || e.key === "Enter") e.stopPropagation()
      }}
    >
      <span id={label} className="sr-only">
        {t("enginePick.title")}
      </span>
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain p-3 w-narrow:gap-4 w-narrow:px-4">
        {children}
      </div>
      {foot && (
        <div className="flex flex-none flex-col gap-2 border-t-hairline border-t-border p-3 w-narrow:px-4 w-narrow:pb-0">
          {foot}
        </div>
      )}
    </div>
  )
}
